import {argon2, createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {isDevLanOriginMatch} from './runtimeConfig';
import {readSmtpConfig, sendPasswordResetSmtpMail, type SmtpConfig} from './smtpMailer';
import {expectedTelemetryAccount, isLocalTelemetryRequest, readTelemetryKey, telemetryPolicyVersion} from './telemetryPrivacy';

export type AccountQuery = (sql: string, params?: unknown[]) => Promise<{rows: unknown[]}>;
export type AccountUser = {id: string; email: string; displayName: string};
type AccountCredentials = AccountUser & {
  passwordHash: string;
  credentialVersion: number;
  emailVerifiedAt?: Date | string | null;
};

export type PasswordResetMailer = (params: {
  config: SmtpConfig;
  to: string;
  displayName: string;
  resetUrl: string;
  token: string;
}) => Promise<void>;

const sessionLifetime = 7 * 24 * 60 * 60;
const passwordResetLifetimeSeconds = 30 * 60;
export const RECOVERY_CODE_COUNT = 8;
export const ARGON2_DEFAULT_CONCURRENCY = 4;
export const ARGON2_MAX_QUEUE_SIZE = 32;

const passwordVersion = 'argon2id-v1';
const dummyPasswordHash = `${passwordVersion}:${Buffer.alloc(16).toString('base64url')}:${Buffer.alloc(32).toString('base64url')}`;
const accountColumns = 'id, email, display_name AS "displayName"';
const credentialColumns = `${accountColumns}, password_hash AS "passwordHash", credential_version AS "credentialVersion", email_verified_at AS "emailVerifiedAt"`;

export class AuthOverloadedError extends Error {
  readonly statusCode = 503;
  readonly code = 'auth_overloaded';
  constructor(message = 'Hệ thống xác thực đang bận, vui lòng thử lại sau giây lát.') {
    super(message);
    this.name = 'AuthOverloadedError';
  }
}

export function resolveArgon2Concurrency(env = process.env): number {
  const parsed = Number.parseInt(env.ARGON2_MAX_CONCURRENCY ?? '', 10);
  if (!Number.isFinite(parsed)) return ARGON2_DEFAULT_CONCURRENCY;
  return Math.min(8, Math.max(1, parsed));
}

export function createArgon2Semaphore(
  getMaxConcurrency: () => number = () => resolveArgon2Concurrency(),
  maxQueue = ARGON2_MAX_QUEUE_SIZE,
) {
  let active = 0;
  const queue: Array<() => void> = [];

  const pump = () => {
    while (active < getMaxConcurrency() && queue.length > 0) {
      const next = queue.shift();
      if (!next) break;
      active += 1;
      next();
    }
  };

  const run = async <T>(task: () => Promise<T>): Promise<T> => {
    const limit = getMaxConcurrency();
    if (active < limit && queue.length === 0) {
      active += 1;
    } else {
      if (queue.length >= maxQueue) {
        throw new AuthOverloadedError();
      }
      await new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    }
    try {
      return await task();
    } finally {
      active -= 1;
      pump();
    }
  };

  return {
    run,
    stats: () => ({active, queued: queue.length, maxConcurrency: getMaxConcurrency(), maxQueue}),
  };
}

export const argon2Semaphore = createArgon2Semaphore();

function derivePasswordKeyRaw(password: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => argon2('argon2id', {
    message: Buffer.from(password.normalize('NFC'), 'utf8'),
    nonce,
    memory: 19 * 1024,
    passes: 2,
    parallelism: 1,
    tagLength: 32,
  }, (error, key) => (error ? reject(error) : resolve(key))));
}

function derivePasswordKey(password: string, nonce: Buffer): Promise<Buffer> {
  return argon2Semaphore.run(() => derivePasswordKeyRaw(password, nonce));
}

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derivePasswordKey(password, nonce);
  return `${passwordVersion}:${nonce.toString('base64url')}:${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [version, encodedNonce, encodedKey] = storedHash.split(':');
  if (version !== passwordVersion || !encodedNonce || !encodedKey) return false;
  const nonce = Buffer.from(encodedNonce, 'base64url');
  const expected = Buffer.from(encodedKey, 'base64url');
  if (nonce.length !== 16 || expected.length !== 32) return false;
  const actual = await derivePasswordKey(password, nonce);
  return timingSafeEqual(actual, expected);
}

const COMMON_WEAK_PASSWORDS = new Set([
  '1234567890',
  '12345678901',
  '123456789012',
  '0123456789',
  '0987654321',
  '9876543210',
  'password123',
  'password1234',
  'password12345',
  'p@ssw0rd123',
  'passw0rd123',
  'qwerty1234',
  'qwerty12345',
  'qwerty123456',
  'qwertyuiop',
  'asdfghjkl;',
  'zxcvbnm123',
  '1q2w3e4r5t',
  '1qaz2wsx3e',
  'qazwsxedc1',
  'swmusic123',
  'swmusic1234',
  'swmusic2025',
  'swmusic2026',
  'admin12345',
  'admin123456',
  'welcome123',
  'welcome1234',
  'letmein1234',
  'iloveyou123',
  'abc1234567',
  'abc12345678',
  'matkhau123',
  'matkhau1234',
  'vietnam123',
  'vietnam1234',
  'nghenhac123',
]);

const WEAK_ROOT_PATTERN =
  /^(?:[0-9!@#$%^&*._-]*)?(?:password|p@ssw0rd|passw0rd|qwerty|qwertyuiop|asdfghjkl|zxcvbnm|swmusic|matkhau|admin|administrator|welcome|letmein|iloveyou|monkey|dragon|sunshine|princess|football)(?:[0-9!@#$%^&*._-]*)?$/i;

const LINEAR_SEQUENCES = [
  '01234567890123456789',
  '98765432109876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'zyxwvutsrqponmlkjihgfedcba',
  'qwertyuiopasdfghjklzxcvbnm',
  'mnbvcxzlkjhgfdsapoiuytrewq',
];

function foldTextForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function hasMonotonicStepSequence(compact: string): boolean {
  const chars = [...compact];
  if (chars.length < 8) return false;
  let ascRun = 1;
  let descRun = 1;
  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1].codePointAt(0) ?? 0;
    const cur = chars[i].codePointAt(0) ?? 0;
    const diff = cur - prev;
    ascRun = diff === 1 ? ascRun + 1 : 1;
    descRun = diff === -1 ? descRun + 1 : 1;
    if (ascRun >= chars.length || descRun >= chars.length || ascRun >= 9 || descRun >= 9) {
      return true;
    }
  }
  return false;
}

export function validatePasswordStrength(
  password: string,
  context?: {email?: string | null; displayName?: string | null},
): string | null {
  const normalized = password.normalize('NFC').trim().toLowerCase();
  const compact = normalized.replace(/[\s_-]+/g, '');

  if (!compact || COMMON_WEAK_PASSWORDS.has(normalized) || COMMON_WEAK_PASSWORDS.has(compact) || WEAK_ROOT_PATTERN.test(compact)) {
    return 'Mật khẩu quá phổ biến hoặc dễ đoán. Hãy chọn mật khẩu mạnh hơn.';
  }

  const compactChars = [...compact];
  if (
    new Set(compactChars).size <= 2
    || /(.)\1{6,}/u.test(compact)
    || /^(.{1,3})\1{2,}$/u.test(compact)
  ) {
    return 'Mật khẩu không được là chuỗi ký tự lặp lại đơn điệu.';
  }

  if (
    (compact.length >= 6 && LINEAR_SEQUENCES.some((seq) => seq.includes(compact)))
    || hasMonotonicStepSequence(compact)
  ) {
    return 'Mật khẩu không được là chuỗi ký tự tăng hoặc giảm liên tiếp đơn giản.';
  }

  const foldedPassword = foldTextForMatch(password);
  const compactFoldedPassword = foldedPassword.replace(/[\s._+-]+/g, '');

  const rawEmail = context?.email?.trim().toLowerCase() ?? '';
  if (rawEmail) {
    if (normalized.includes(rawEmail)) {
      return 'Mật khẩu không được chứa địa chỉ email của bạn.';
    }
    const localPart = rawEmail.split('@')[0]?.trim() ?? '';
    if (localPart.length >= 3 && normalized.includes(localPart)) {
      return 'Mật khẩu không được chứa phần tên email của bạn.';
    }
    const compactLocal = foldTextForMatch(localPart).replace(/[\s._+-]+/g, '');
    if (compactLocal.length >= 3 && compactFoldedPassword.includes(compactLocal)) {
      return 'Mật khẩu không được chứa phần tên email của bạn.';
    }
  }

  const rawName = context?.displayName?.normalize('NFC').trim().toLowerCase() ?? '';
  if (rawName) {
    if ([...rawName].length >= 3 && normalized.includes(rawName)) {
      return 'Mật khẩu không được chứa tên hiển thị của bạn.';
    }
    const compactName = foldTextForMatch(rawName).replace(/[\s._+-]+/g, '');
    if (compactName.length >= 3 && compactFoldedPassword.includes(compactName)) {
      return 'Mật khẩu không được chứa tên hiển thị của bạn.';
    }
  }

  return null;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): Array<{code: string; hash: string}> {
  const seen = new Set<string>();
  const generated: Array<{code: string; hash: string}> = [];
  while (generated.length < count) {
    // 16 random bytes = 128-bit cryptographic entropy, hashed strictly with SHA-256 (0 Argon2 RAM overhead)
    const rawHex = randomBytes(16).toString('hex').toUpperCase();
    if (seen.has(rawHex)) continue;
    seen.add(rawHex);
    const formatted = `${rawHex.slice(0, 8)}-${rawHex.slice(8, 16)}-${rawHex.slice(16, 24)}-${rawHex.slice(24, 32)}`;
    generated.push({code: formatted, hash: digest(rawHex)});
  }
  return generated;
}

export function normalizeRecoveryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toUpperCase().replace(/[\s-]+/g, '');
  return /^[A-F0-9]{32}$/.test(cleaned) ? cleaned : null;
}

function configuredInviteCode(): string | null {
  const raw = process.env.REGISTRATION_INVITE_CODE?.trim() ?? '';
  return raw.length > 0 ? raw : null;
}

function verifyRegistrationInviteCode(expectedSecret: string, candidate: unknown): boolean {
  if (typeof candidate !== 'string') return false;
  const trimmedCandidate = candidate.trim();
  if (!trimmedCandidate || trimmedCandidate.length > 256) return false;
  const expectedDigest = createHash('sha256').update(expectedSecret.trim(), 'utf8').digest();
  const candidateDigest = createHash('sha256').update(trimmedCandidate, 'utf8').digest();
  return timingSafeEqual(expectedDigest, candidateDigest);
}

function emailFrom(value: unknown) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[!-?A-~]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email) ? email : null;
}

function nameFrom(value: unknown) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && [...name].length <= 80 && !/\p{Cc}/u.test(name) ? name : null;
}

function isPassword(value: unknown, minimum = 1): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const length = [...value.normalize('NFC')].length;
  return length >= minimum && length <= 128;
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function cookieName() {
  return process.env.NODE_ENV === 'production' ? '__Host-swmusic_session' : 'swmusic_session';
}

function sessionCookie(value: string, lifetime = sessionLifetime) {
  const cookie = `${cookieName()}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${lifetime}`;
  return process.env.NODE_ENV === 'production' ? `${cookie}; Secure` : cookie;
}

function tokenHashFrom(request: FastifyRequest) {
  const prefix = `${cookieName()}=`;
  const cookies = request.headers.cookie?.split(';').map((value) => value.trim()).filter((value) => value.startsWith(prefix));
  const token = cookies?.length === 1 ? cookies[0].slice(prefix.length) : '';
  return /^[\w-]{43}$/.test(token) ? digest(token) : null;
}

function issueToken() {
  const token = randomBytes(32).toString('base64url');
  return {token, hash: digest(token)};
}

function issuePasswordResetToken() {
  // 24 random bytes = 192-bit entropy (>= 128-bit), hashed strictly with SHA-256
  const token = randomBytes(24).toString('base64url');
  return {token, hash: digest(token)};
}

function requireQuery(query?: AccountQuery): AccountQuery {
  if (!query) throw new Error('Account storage unavailable');
  return query;
}

function publicUser({id, email, displayName}: AccountUser): AccountUser {
  return {id, email, displayName};
}

const validSessionJoin = `JOIN app.account_sessions AS s ON s.user_id = u.id
  AND s.credential_version = u.credential_version AND s.expires_at > now() WHERE s.token_hash = $1`;

export async function readAccountSession(request: FastifyRequest, query?: AccountQuery): Promise<AccountUser | null> {
  const tokenHash = tokenHashFrom(request);
  if (!tokenHash) return null;
  const result = await requireQuery(query)(`SELECT u.id, u.email, u.display_name AS "displayName"
    FROM app.account_users AS u ${validSessionJoin}`, [tokenHash]);
  const user = result.rows[0] as AccountUser | undefined;
  return user ? publicUser(user) : null;
}

export function isAccountMutationAllowed(request: FastifyRequest, allowedOrigin: string): boolean {
  const fetchSite = request.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  const origin = request.headers.origin;
  if (!origin) return fetchSite === 'same-origin';
  if (origin === allowedOrigin) return true;
  return process.env.NODE_ENV !== 'production' && fetchSite === 'same-origin' &&
    isDevLanOriginMatch(origin, allowedOrigin);
}

function fail(reply: FastifyReply, status: number, error: string, message: string) {
  return reply.code(status).send({error, message});
}

export function requireAccountScope(request: FastifyRequest, reply: FastifyReply, accountId: string): boolean {
  if (request.headers['x-swmusic-account'] === accountId) return true;
  fail(reply, 409, 'account_scope_changed', 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
  return false;
}

// Collect bounded login attempts by normalized email in addition to Fastify's IP cap.
// Clearing a successful attempt only clears the window it was counted in.
export function createLoginLimit(maxEntries = 10_000, maxAttempts = 8) {
  const windows = new Map<string, {attempts: number; expiresAt: number}>();
  const duration = 15 * 60 * 1000;
  let sweepAt = 0;
  return (key: string) => {
    const now = Date.now();
    if (now >= sweepAt) {
      for (const [emailKey, window] of windows) if (window.expiresAt <= now) windows.delete(emailKey);
      sweepAt = now + 60_000;
    }
    let window = windows.get(key);
    if (window && window.expiresAt <= now) {
      windows.delete(key);
      window = undefined;
    }
    if (!window) {
      if (windows.size >= maxEntries) {
        for (const [emailKey, entry] of windows) {
          if (entry.expiresAt <= now) windows.delete(emailKey);
        }
        if (windows.size >= maxEntries) {
          const oldestKey = windows.keys().next().value;
          if (oldestKey !== undefined) windows.delete(oldestKey);
        }
      }
      window = {attempts: 0, expiresAt: now + duration};
      windows.set(key, window);
    } else {
      windows.delete(key);
      windows.set(key, window);
    }
    if (window.attempts >= maxAttempts) return {retryAfter: Math.ceil((window.expiresAt - now) / 1000)};
    window.attempts += 1;
    const trackedWindow = window;
    return {
      clear: () => {
        if (windows.get(key) === trackedWindow) windows.delete(key);
      },
      rollback: () => {
        if (windows.get(key) === trackedWindow && trackedWindow.attempts > 0) {
          trackedWindow.attempts -= 1;
        }
      },
    };
  };
}

export async function pruneExpiredSessions(query: AccountQuery, batchLimit = 500): Promise<number> {
  const safeLimit = Number.isFinite(batchLimit) ? Math.max(1, Math.min(10_000, Math.trunc(batchLimit))) : 500;
  const result = await query(
    `WITH expired_batch AS (
       SELECT token_hash
       FROM app.account_sessions
       WHERE expires_at <= now()
       ORDER BY expires_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     DELETE FROM app.account_sessions AS s
     USING expired_batch AS b
     WHERE s.token_hash = b.token_hash
     RETURNING s.token_hash`,
    [safeLimit],
  );
  return result.rows.length;
}

export async function pruneExpiredPasswordResets(query: AccountQuery, batchLimit = 500): Promise<number> {
  const safeLimit = Number.isFinite(batchLimit) ? Math.max(1, Math.min(10_000, Math.trunc(batchLimit))) : 500;
  const result = await query(
    `WITH expired_resets AS (
       SELECT token_hash
       FROM app.account_password_resets
       WHERE expires_at <= now() OR used_at IS NOT NULL
       ORDER BY expires_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     DELETE FROM app.account_password_resets AS pr
     USING expired_resets AS b
     WHERE pr.token_hash = b.token_hash
     RETURNING pr.token_hash`,
    [safeLimit],
  );
  return result.rows.length;
}

const invalidCredentials = 'Email hoặc mật khẩu chưa đúng.';

export function registerAccountRoutes(
  app: FastifyInstance,
  query: AccountQuery | undefined,
  allowedOrigin: string,
  sendResetMail: PasswordResetMailer = ({config, to, displayName, resetUrl}) =>
    sendPasswordResetSmtpMail({config, to, displayName, resetUrl}),
) {
  const beginLogin = createLoginLimit();
  const beginResetConfirm = createLoginLimit(10_000, 6);
  const beginResetRequest = createLoginLimit(10_000, 5);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isAccountMutationAllowed(request, allowedOrigin)) {
      return fail(reply, 403, 'invalid_origin', 'Yêu cầu này cần được gửi từ SW Music.');
    }
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AuthOverloadedError) {
      return fail(reply, 503, 'auth_overloaded', error.message);
    }
    const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
    if (status === 429) return fail(reply, 429, 'rate_limited', 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.');
    if (status === 400 || status === 413 || status === 415) {
      return fail(reply, status, 'invalid_input', 'Dữ liệu tài khoản không hợp lệ.');
    }
    return fail(reply, 503, 'account_storage_unavailable', 'Chưa kết nối được dịch vụ tài khoản. Hãy thử lại sau.');
  });

  app.get('/api/auth/session', async (request) => ({
    user: await readAccountSession(request, query),
    registrationInviteRequired: configuredInviteCode() !== null,
  }));

  app.post<{Body: {email?: unknown; password?: unknown; displayName?: unknown; inviteCode?: unknown}}>('/api/auth/register', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 5, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const inviteSecret = configuredInviteCode();
    if (inviteSecret !== null && !verifyRegistrationInviteCode(inviteSecret, request.body?.inviteCode)) {
      return fail(reply, 403, 'invalid_invite_code', 'Mã mời đăng ký không hợp lệ.');
    }

    const email = emailFrom(request.body?.email);
    const displayName = nameFrom(request.body?.displayName);
    const password = request.body?.password;
    if (!email || !displayName || !isPassword(password, 10)) {
      return fail(reply, 400, 'invalid_input', 'Hãy nhập tên, email hợp lệ và mật khẩu từ 10 đến 128 ký tự.');
    }
    const weakError = validatePasswordStrength(password, {email, displayName});
    if (weakError) {
      return fail(reply, 400, 'weak_password', weakError);
    }

    const runQuery = requireQuery(query);
    const passwordHash = await hashPassword(password);
    const {token, hash} = issueToken();
    const result = await runQuery(`WITH new_user AS (
      INSERT INTO app.account_users(email, display_name, password_hash) VALUES($1, $2, $3)
      ON CONFLICT (email) DO NOTHING RETURNING ${accountColumns}, credential_version
    ), added_session AS (
      INSERT INTO app.account_sessions(token_hash, user_id, credential_version, expires_at)
      SELECT $4, id, credential_version, now() + make_interval(secs => $5::integer) FROM new_user RETURNING user_id
    ), retired_sessions AS (
      DELETE FROM app.account_sessions WHERE $6::text IS NOT NULL AND token_hash = $6 AND EXISTS (SELECT 1 FROM new_user)
    ) SELECT id, email, "displayName" FROM new_user JOIN added_session ON id = user_id`,
    [email, displayName, passwordHash, hash, sessionLifetime, tokenHashFrom(request)]);
    const user = result.rows[0] as AccountUser | undefined;
    if (!user) return fail(reply, 409, 'registration_conflict', 'Email này đã có tài khoản. Bạn có thể đăng nhập.');
    reply.header('Set-Cookie', sessionCookie(token));
    return reply.code(201).send({user: publicUser(user)});
  });

  app.post<{Body: {email?: unknown; password?: unknown}}>('/api/auth/login', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 12, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const email = emailFrom(request.body?.email);
    const password = request.body?.password;
    if (!email || !isPassword(password)) return fail(reply, 400, 'invalid_input', 'Hãy nhập email và mật khẩu hợp lệ.');
    const runQuery = requireQuery(query);
    const limit = beginLogin(digest(email));
    if (limit.retryAfter !== undefined) {
      reply.header('Retry-After', limit.retryAfter);
      return fail(reply, 429, 'rate_limited', 'Bạn đã thử đăng nhập nhiều lần. Vui lòng thử lại sau.');
    }
    const found = await runQuery(`SELECT ${credentialColumns} FROM app.account_users WHERE email = $1`, [email]);
    const user = found.rows[0] as AccountCredentials | undefined;
    let verified = false;
    try {
      verified = await verifyPassword(password, user?.passwordHash ?? dummyPasswordHash);
    } catch (error) {
      if (error instanceof AuthOverloadedError) limit.rollback?.();
      throw error;
    }
    if (!user || !verified) return fail(reply, 401, 'invalid_credentials', invalidCredentials);

    if (process.env.REQUIRE_EMAIL_VERIFICATION === 'true' && !user.emailVerifiedAt) {
      return fail(
        reply,
        403,
        'email_verification_required',
        'Tài khoản chưa được xác minh email. Vui lòng xác minh email trước khi đăng nhập.',
      );
    }

    const {token, hash} = issueToken();
    const result = await runQuery(`WITH current_user_row AS (
      SELECT id, credential_version FROM app.account_users WHERE id = $1 AND credential_version = $2 FOR SHARE
    ), added_session AS (
      INSERT INTO app.account_sessions(token_hash, user_id, credential_version, expires_at)
      SELECT $3, id, credential_version, now() + make_interval(secs => $4::integer) FROM current_user_row RETURNING user_id
    ), retired_sessions AS (
      DELETE FROM app.account_sessions WHERE $5::text IS NOT NULL AND token_hash = $5 AND EXISTS (SELECT 1 FROM added_session)
    ) SELECT user_id FROM added_session`, [user.id, user.credentialVersion, hash, sessionLifetime, tokenHashFrom(request)]);
    if (!result.rows.length) return fail(reply, 401, 'invalid_credentials', invalidCredentials);
    limit.clear?.();
    reply.header('Set-Cookie', sessionCookie(token));
    return {user: publicUser(user)};
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const tokenHash = tokenHashFrom(request);
    const user = await readAccountSession(request, query);
    if (!user || !tokenHash) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    if (!requireAccountScope(request, reply, user.id)) return;
    const deleted = await requireQuery(query)(`DELETE FROM app.account_sessions WHERE token_hash = $1
      AND user_id = $2 AND expires_at > now() RETURNING user_id`, [tokenHash, user.id]);
    if (!deleted.rows.length) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    reply.header('Set-Cookie', sessionCookie('', 0));
    return reply.code(204).send();
  });

  app.patch<{Body: {displayName?: unknown}}>('/api/auth/profile', {bodyLimit: 4 * 1024}, async (request, reply) => {
    const displayName = nameFrom(request.body?.displayName);
    if (!displayName) return fail(reply, 400, 'invalid_input', 'Tên hiển thị phải có từ 1 đến 80 ký tự.');
    const tokenHash = tokenHashFrom(request);
    const account = await readAccountSession(request, query);
    if (!account || !tokenHash) return fail(reply, 401, 'unauthenticated', 'Hãy đăng nhập để chỉnh sửa tài khoản.');
    if (!requireAccountScope(request, reply, account.id)) return;
    const result = await requireQuery(query)(`UPDATE app.account_users AS u SET display_name = $1
      WHERE u.id = $3 AND EXISTS (SELECT 1 FROM app.account_sessions AS s WHERE s.token_hash = $2 AND s.user_id = u.id
        AND s.credential_version = u.credential_version AND s.expires_at > now()) RETURNING ${accountColumns}`,
    [displayName, tokenHash, account.id]);
    const user = result.rows[0] as AccountUser | undefined;
    if (!user) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    return {user: publicUser(user)};
  });

  app.post<{Body: {currentPassword?: unknown; newPassword?: unknown}}>('/api/auth/password', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 6, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const currentPassword = request.body?.currentPassword;
    const newPassword = request.body?.newPassword;
    if (!isPassword(currentPassword) || !isPassword(newPassword, 10)) {
      return fail(reply, 400, 'invalid_input', 'Hãy nhập mật khẩu hiện tại và mật khẩu mới từ 10 đến 128 ký tự.');
    }
    if (currentPassword.normalize('NFC') === newPassword.normalize('NFC')) {
      return fail(reply, 400, 'invalid_input', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
    }
    const earlyWeakError = validatePasswordStrength(newPassword);
    if (earlyWeakError) {
      return fail(reply, 400, 'weak_password', earlyWeakError);
    }
    const tokenHash = tokenHashFrom(request);
    if (!tokenHash) return fail(reply, 401, 'unauthenticated', 'Hãy đăng nhập để đổi mật khẩu.');

    const runQuery = requireQuery(query);
    const found = await runQuery(`SELECT u.id, u.email, u.display_name AS "displayName",
        u.password_hash AS "passwordHash", u.credential_version AS "credentialVersion"
      FROM app.account_users AS u ${validSessionJoin}`, [tokenHash]);
    const user = found.rows[0] as AccountCredentials | undefined;
    if (!user) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    if (!requireAccountScope(request, reply, user.id)) return;

    const contextualWeakError = validatePasswordStrength(newPassword, {
      email: user.email,
      displayName: user.displayName,
    });
    if (contextualWeakError) {
      return fail(reply, 400, 'weak_password', contextualWeakError);
    }

    if (!await verifyPassword(currentPassword, user.passwordHash)) {
      return fail(reply, 403, 'invalid_credentials', 'Mật khẩu hiện tại chưa đúng.');
    }

    const passwordHash = await hashPassword(newPassword);
    const {token, hash} = issueToken();
    const result = await runQuery(`WITH changed_user AS (
      UPDATE app.account_users AS u SET password_hash = $1, credential_version = u.credential_version + 1
      WHERE u.id = $2 AND u.credential_version = $3 AND EXISTS (
        SELECT 1 FROM app.account_sessions AS s WHERE s.token_hash = $4 AND s.user_id = u.id
          AND s.credential_version = u.credential_version AND s.expires_at > now()
      ) RETURNING u.id, u.credential_version
    ), retired_sessions AS (
      DELETE FROM app.account_sessions AS s USING changed_user AS u WHERE s.user_id = u.id
        AND s.credential_version < u.credential_version
    ), retired_resets AS (
      DELETE FROM app.account_password_resets AS pr USING changed_user AS u
      WHERE pr.user_id = u.id AND pr.used_at IS NULL
    ), added_session AS (
      INSERT INTO app.account_sessions(token_hash, user_id, credential_version, expires_at)
      SELECT $5, id, credential_version, now() + make_interval(secs => $6::integer) FROM changed_user RETURNING user_id
    ) SELECT user_id FROM added_session`, [passwordHash, user.id, user.credentialVersion, tokenHash, hash, sessionLifetime]);
    if (!result.rows.length) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    reply.header('Set-Cookie', sessionCookie(token));
    return reply.code(204).send();
  });

  app.post<{Body: {currentPassword?: unknown}}>('/api/auth/recovery-codes/regenerate', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 5, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const currentPassword = request.body?.currentPassword;
    if (!isPassword(currentPassword)) {
      return fail(reply, 400, 'invalid_input', 'Hãy nhập mật khẩu hiện tại để tạo mã khôi phục.');
    }
    const tokenHash = tokenHashFrom(request);
    if (!tokenHash) return fail(reply, 401, 'unauthenticated', 'Hãy đăng nhập để tạo mã khôi phục.');

    const runQuery = requireQuery(query);
    const found = await runQuery(`SELECT u.id, u.email, u.display_name AS "displayName",
        u.password_hash AS "passwordHash", u.credential_version AS "credentialVersion"
      FROM app.account_users AS u ${validSessionJoin}`, [tokenHash]);
    const user = found.rows[0] as AccountCredentials | undefined;
    if (!user) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    if (!requireAccountScope(request, reply, user.id)) return;

    if (!await verifyPassword(currentPassword, user.passwordHash)) {
      return fail(reply, 403, 'invalid_credentials', 'Mật khẩu hiện tại chưa đúng.');
    }

    const generated = generateRecoveryCodes(RECOVERY_CODE_COUNT);
    const codeHashes = generated.map((entry) => entry.hash);
    const saved = await runQuery(
      `WITH verified_user AS (
         SELECT u.id
         FROM app.account_users AS u
         JOIN app.account_sessions AS s ON s.user_id = u.id
           AND s.credential_version = u.credential_version
           AND s.expires_at > now()
         WHERE u.id = $1 AND s.token_hash = $2
         FOR NO KEY UPDATE OF u
       ), cleared_codes AS (
         DELETE FROM app.account_recovery_codes AS rc
         USING verified_user AS vu
         WHERE rc.user_id = vu.id
       ), inserted_codes AS (
         INSERT INTO app.account_recovery_codes (user_id, code_hash)
         SELECT vu.id, h.code_hash
         FROM verified_user AS vu
         CROSS JOIN unnest($3::text[]) AS h(code_hash)
         RETURNING id
       )
       SELECT count(*)::int AS count FROM inserted_codes`,
      [user.id, tokenHash, codeHashes],
    );
    const insertedCount = (saved.rows[0] as {count?: number} | undefined)?.count ?? 0;
    if (insertedCount !== RECOVERY_CODE_COUNT) {
      return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    }
    return reply.code(200).send({
      recoveryCodes: generated.map((entry) => entry.code),
      count: RECOVERY_CODE_COUNT,
    });
  });

  app.post<{Body: {email?: unknown}}>('/api/auth/password-reset/request', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 5, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const email = emailFrom(request.body?.email);
    if (!email) {
      return fail(reply, 400, 'invalid_input', 'Hãy nhập địa chỉ email hợp lệ.');
    }
    const limit = beginResetRequest(digest(`reset-req:${email}`));
    if (limit.retryAfter !== undefined) {
      reply.header('Retry-After', limit.retryAfter);
      return fail(reply, 429, 'rate_limited', 'Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.');
    }

    const smtpConfig = readSmtpConfig();
    const neutralResponse = {
      ok: true,
      delivery: smtpConfig ? ('email' as const) : ('recovery_code' as const),
      allowRecoveryCodeReset: true,
      message: smtpConfig
        ? 'Nếu email đã đăng ký, liên kết đặt lại mật khẩu có hiệu lực 30 phút đã được gửi. Bạn cũng có thể đặt lại bằng mã khôi phục.'
        : 'Máy chủ chưa cấu hình gửi email tự động. Hãy đặt lại mật khẩu trực tiếp bằng mã khôi phục 1 lần.',
    };

    if (!smtpConfig) {
      return reply.code(200).send(neutralResponse);
    }

    const runQuery = requireQuery(query);
    const found = await runQuery(`SELECT ${accountColumns} FROM app.account_users WHERE email = $1`, [email]);
    const targetUser = found.rows[0] as AccountUser | undefined;
    if (targetUser) {
      const {token, hash} = issuePasswordResetToken();
      await runQuery(
        `WITH retired_resets AS (
           DELETE FROM app.account_password_resets
           WHERE user_id = $1 AND (expires_at <= now() OR used_at IS NULL)
         )
         INSERT INTO app.account_password_resets (token_hash, user_id, expires_at)
         VALUES ($2, $1, now() + make_interval(secs => $3::integer))`,
        [targetUser.id, hash, passwordResetLifetimeSeconds],
      );
      const resetUrl = `${allowedOrigin.replace(/\/$/, '')}/login?resetToken=${encodeURIComponent(token)}`;
      try {
        await sendResetMail({
          config: smtpConfig,
          to: targetUser.email,
          displayName: targetUser.displayName,
          resetUrl,
          token,
        });
      } catch {
        // Keep identical 200 response so upstream SMTP failures never leak user existence
      }
    }

    return reply.code(200).send(neutralResponse);
  });

  app.post<{Body: {email?: unknown; recoveryCode?: unknown; token?: unknown; newPassword?: unknown}}>(
    '/api/auth/password-reset/confirm',
    {
      bodyLimit: 4 * 1024,
      config: {rateLimit: {max: 6, timeWindow: '1 minute'}},
    },
    async (request, reply) => {
      const newPassword = request.body?.newPassword;
      if (!isPassword(newPassword, 10)) {
        return fail(reply, 400, 'invalid_input', 'Mật khẩu mới phải có từ 10 đến 128 ký tự.');
      }
      const earlyWeakError = validatePasswordStrength(newPassword);
      if (earlyWeakError) {
        return fail(reply, 400, 'weak_password', earlyWeakError);
      }

      const runQuery = requireQuery(query);
      const rawToken = typeof request.body?.token === 'string' ? request.body.token.trim() : '';

      if (rawToken) {
        if (!/^[\w-]{20,128}$/.test(rawToken)) {
          return fail(reply, 400, 'invalid_reset_token', 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
        }
        const tokenHash = digest(rawToken);
        const limit = beginResetConfirm(`token:${tokenHash.slice(0, 24)}`);
        if (limit.retryAfter !== undefined) {
          reply.header('Retry-After', limit.retryAfter);
          return fail(reply, 429, 'rate_limited', 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.');
        }

        const lookup = await runQuery(
          `SELECT u.id, u.email, u.display_name AS "displayName"
           FROM app.account_password_resets AS pr
           JOIN app.account_users AS u ON u.id = pr.user_id
           WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > now()`,
          [tokenHash],
        );
        const targetUser = lookup.rows[0] as AccountUser | undefined;
        if (!targetUser) {
          return fail(reply, 400, 'invalid_reset_token', 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
        }

        const contextualWeak = validatePasswordStrength(newPassword, {
          email: targetUser.email,
          displayName: targetUser.displayName,
        });
        if (contextualWeak) {
          return fail(reply, 400, 'weak_password', contextualWeak);
        }

        const passwordHash = await hashPassword(newPassword);
        const updated = await runQuery(
          `WITH consumed_token AS (
             UPDATE app.account_password_resets
             SET used_at = now()
             WHERE token_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()
             RETURNING user_id
           ), updated_user AS (
             UPDATE app.account_users AS u
             SET password_hash = $3, credential_version = u.credential_version + 1
             FROM consumed_token AS ct
             WHERE u.id = ct.user_id
             RETURNING u.id
           ), revoked_sessions AS (
             DELETE FROM app.account_sessions AS s
             USING updated_user AS uu
             WHERE s.user_id = uu.id
           ), retired_resets AS (
             DELETE FROM app.account_password_resets
             USING updated_user AS uu
             WHERE user_id = uu.id AND token_hash <> $1 AND used_at IS NULL
           )
           SELECT id FROM updated_user`,
          [tokenHash, targetUser.id, passwordHash],
        );
        if (!updated.rows.length) {
          return fail(reply, 400, 'invalid_reset_token', 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
        }
        limit.clear?.();
        reply.header('Set-Cookie', sessionCookie('', 0));
        return reply.code(200).send({
          ok: true,
          message: 'Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
        });
      }

      const email = emailFrom(request.body?.email);
      const normalizedCode = normalizeRecoveryCode(request.body?.recoveryCode);
      if (!email || !normalizedCode) {
        return fail(reply, 400, 'invalid_input', 'Hãy nhập email và mã khôi phục hợp lệ.');
      }

      const limit = beginResetConfirm(digest(`recovery:${email}`));
      if (limit.retryAfter !== undefined) {
        reply.header('Retry-After', limit.retryAfter);
        return fail(reply, 429, 'rate_limited', 'Bạn đã thử khôi phục mật khẩu quá nhiều lần. Vui lòng thử lại sau.');
      }

      const codeHash = digest(normalizedCode);
      const lookup = await runQuery(
        `SELECT u.id, u.email, u.display_name AS "displayName"
         FROM app.account_users AS u
         JOIN app.account_recovery_codes AS rc ON rc.user_id = u.id
         WHERE u.email = $1 AND rc.code_hash = $2 AND rc.used_at IS NULL`,
        [email, codeHash],
      );
      const targetUser = lookup.rows[0] as AccountUser | undefined;
      if (!targetUser) {
        return fail(reply, 400, 'invalid_recovery_code', 'Email hoặc mã khôi phục không hợp lệ hoặc đã được sử dụng.');
      }

      const contextualWeak = validatePasswordStrength(newPassword, {
        email: targetUser.email,
        displayName: targetUser.displayName,
      });
      if (contextualWeak) {
        return fail(reply, 400, 'weak_password', contextualWeak);
      }

      const passwordHash = await hashPassword(newPassword);
      const updated = await runQuery(
        `WITH consumed_code AS (
           UPDATE app.account_recovery_codes AS rc
           SET used_at = now()
           WHERE rc.user_id = $1 AND rc.code_hash = $2 AND rc.used_at IS NULL
           RETURNING rc.user_id
         ), updated_user AS (
           UPDATE app.account_users AS u
           SET password_hash = $3, credential_version = u.credential_version + 1
           FROM consumed_code AS cc
           WHERE u.id = cc.user_id
           RETURNING u.id
         ), revoked_sessions AS (
           DELETE FROM app.account_sessions AS s
           USING updated_user AS uu
           WHERE s.user_id = uu.id
         ), retired_resets AS (
           DELETE FROM app.account_password_resets AS pr
           USING updated_user AS uu
           WHERE pr.user_id = uu.id AND pr.used_at IS NULL
         )
         SELECT id FROM updated_user`,
        [targetUser.id, codeHash, passwordHash],
      );
      if (!updated.rows.length) {
        return fail(reply, 400, 'invalid_recovery_code', 'Email hoặc mã khôi phục không hợp lệ hoặc đã được sử dụng.');
      }
      limit.clear?.();
      reply.header('Set-Cookie', sessionCookie('', 0));
      return reply.code(200).send({
        ok: true,
        message: 'Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
      });
    },
  );

  const telemetryAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await readAccountSession(request, query);
    const expected = expectedTelemetryAccount(request);
    if (expected !== (user?.id ?? undefined)) {
      fail(reply, 409, 'account_scope_changed', 'Phiên đăng nhập đã thay đổi.');
      return null;
    }
    if (!user) fail(reply, 401, 'unauthenticated', 'Hãy đăng nhập để thực hiện thao tác.');
    return user;
  };

  const telemetryState = async (request: FastifyRequest, userId: string) => {
    const result = await requireQuery(query)(`
      SELECT u.account_class, COALESCE(c.granted_at IS NOT NULL AND c.withdrawn_at IS NULL AND c.policy_version = $2, FALSE) AS enabled
      FROM app.account_users AS u
      LEFT JOIN app.account_telemetry_consent AS c ON c.account_id = u.id
      WHERE u.id = $1
    `, [userId, telemetryPolicyVersion]);
    const state = result.rows[0] as {account_class: string; enabled: boolean} | undefined;
    return {
      enabled: state?.enabled === true,
      policyVersion: telemetryPolicyVersion,
      eligible: Boolean(
        state && ['external', 'internal', 'test'].includes(state.account_class) && readTelemetryKey() &&
        (process.env.NODE_ENV === 'production' || isLocalTelemetryRequest(request))
      )
    };
  };

  app.get('/api/account/telemetry', async (request, reply) => {
    const user = await telemetryAccount(request, reply);
    if (user) return telemetryState(request, user.id);
  });

  app.put<{Body: {enabled?: unknown; policyVersion?: unknown}}>('/api/account/telemetry', {
    bodyLimit: 1024
  }, async (request, reply) => {
    const user = await telemetryAccount(request, reply);
    if (!user) return;
    const body = request.body;
    if (typeof body?.enabled !== 'boolean' || body.policyVersion !== telemetryPolicyVersion) {
      return fail(reply, 400, 'invalid_input', 'Lựa chọn telemetry hoặc phiên bản chính sách không hợp lệ.');
    }
    if (body.enabled && !(await telemetryState(request, user.id)).eligible) {
      return fail(reply, 409, 'telemetry_unavailable', 'Tài khoản chưa đủ điều kiện gửi dữ liệu phân tích.');
    }
    const result = await requireQuery(query)('SELECT app.set_account_telemetry_consent($1, $2, $3) AS saved', [
      user.id, telemetryPolicyVersion, body.enabled
    ]);
    if ((result.rows[0] as {saved?: boolean} | undefined)?.saved !== body.enabled) {
      return fail(reply, 409, 'telemetry_unavailable', 'Không thể lưu lựa chọn telemetry cho tài khoản.');
    }
    return telemetryState(request, user.id);
  });

  app.delete('/api/account/telemetry', async (request, reply) => {
    const user = await telemetryAccount(request, reply);
    if (!user) return;
    await requireQuery(query)('SELECT app.erase_account_telemetry($1)', [user.id]);
    return reply.code(204).send();
  });
}
