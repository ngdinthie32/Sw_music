import {argon2, createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {isDevLanOriginMatch} from './runtimeConfig';
import {expectedTelemetryAccount, isLocalTelemetryRequest, readTelemetryKey, telemetryPolicyVersion} from './telemetryPrivacy';

export type AccountQuery = (sql: string, params?: unknown[]) => Promise<{rows: unknown[]}>;
export type AccountUser = {id: string; email: string; displayName: string};
type AccountCredentials = AccountUser & {passwordHash: string; credentialVersion: number};

const sessionLifetime = 7 * 24 * 60 * 60;
const passwordVersion = 'argon2id-v1';
const dummyPasswordHash = `${passwordVersion}:${Buffer.alloc(16).toString('base64url')}:${Buffer.alloc(32).toString('base64url')}`;
const accountColumns = 'id, email, display_name AS "displayName"';
const credentialColumns = `${accountColumns}, password_hash AS "passwordHash", credential_version AS "credentialVersion"`;

function derivePasswordKey(password: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => argon2('argon2id', {
    message: Buffer.from(password.normalize('NFC'), 'utf8'), nonce, memory: 19 * 1024,
    passes: 2, parallelism: 1, tagLength: 32
  }, (error, key) => error ? reject(error) : resolve(key)));
}

async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derivePasswordKey(password, nonce);
  return `${passwordVersion}:${nonce.toString('base64url')}:${key.toString('base64url')}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [version, encodedNonce, encodedKey] = storedHash.split(':');
  if (version !== passwordVersion || !encodedNonce || !encodedKey) return false;
  const nonce = Buffer.from(encodedNonce, 'base64url');
  const expected = Buffer.from(encodedKey, 'base64url');
  if (nonce.length !== 16 || expected.length !== 32) return false;
  const actual = await derivePasswordKey(password, nonce);
  return timingSafeEqual(actual, expected);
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
export function createLoginLimit(maxEntries = 10_000) {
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
    if (window.attempts >= 8) return {retryAfter: Math.ceil((window.expiresAt - now) / 1000)};
    window.attempts += 1;
    return {clear: () => {if (windows.get(key) === window) windows.delete(key);}};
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

const invalidCredentials = 'Email hoặc mật khẩu chưa đúng.';

export function registerAccountRoutes(app: FastifyInstance, query: AccountQuery | undefined, allowedOrigin: string) {
  const beginLogin = createLoginLimit();
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isAccountMutationAllowed(request, allowedOrigin)) {
      return fail(reply, 403, 'invalid_origin', 'Yêu cầu này cần được gửi từ SW Music.');
    }
  });
  app.setErrorHandler((error, _request, reply) => {
    const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
    if (status === 429) return fail(reply, 429, 'rate_limited', 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.');
    if (status === 400 || status === 413 || status === 415) {
      return fail(reply, status, 'invalid_input', 'Dữ liệu tài khoản không hợp lệ.');
    }
    return fail(reply, 503, 'account_storage_unavailable', 'Chưa kết nối được dịch vụ tài khoản. Hãy thử lại sau.');
  });

  app.get('/api/auth/session', async (request) => ({user: await readAccountSession(request, query)}));

  app.post<{Body: {email?: unknown; password?: unknown; displayName?: unknown}}>('/api/auth/register', {
    bodyLimit: 4 * 1024,
    config: {rateLimit: {max: 5, timeWindow: '1 minute'}}
  }, async (request, reply) => {
    const email = emailFrom(request.body?.email);
    const displayName = nameFrom(request.body?.displayName);
    const password = request.body?.password;
    if (!email || !displayName || !isPassword(password, 10)) {
      return fail(reply, 400, 'invalid_input', 'Hãy nhập tên, email hợp lệ và mật khẩu từ 10 đến 128 ký tự.');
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
    const verified = await verifyPassword(password, user?.passwordHash ?? dummyPasswordHash);
    if (!user || !verified) return fail(reply, 401, 'invalid_credentials', invalidCredentials);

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
    const tokenHash = tokenHashFrom(request);
    if (!tokenHash) return fail(reply, 401, 'unauthenticated', 'Hãy đăng nhập để đổi mật khẩu.');

    const runQuery = requireQuery(query);
    const found = await runQuery(`SELECT u.id, u.password_hash AS "passwordHash", u.credential_version AS "credentialVersion"
      FROM app.account_users AS u ${validSessionJoin}`, [tokenHash]);
    const user = found.rows[0] as AccountCredentials | undefined;
    if (!user) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    if (!requireAccountScope(request, reply, user.id)) return;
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
    ), added_session AS (
      INSERT INTO app.account_sessions(token_hash, user_id, credential_version, expires_at)
      SELECT $5, id, credential_version, now() + make_interval(secs => $6::integer) FROM changed_user RETURNING user_id
    ) SELECT user_id FROM added_session`, [passwordHash, user.id, user.credentialVersion, tokenHash, hash, sessionLifetime]);
    if (!result.rows.length) return fail(reply, 401, 'unauthenticated', 'Phiên đã hết hạn. Hãy đăng nhập lại.');
    reply.header('Set-Cookie', sessionCookie(token));
    return reply.code(204).send();
  });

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
