import {createHash, randomUUID} from 'node:crypto';
import {expect, it, vi} from 'vitest';
import {createApp} from '../apps/api/src/app';
import type {AccountQuery, AccountUser, PasswordResetMailer} from '../apps/api/src/accounts';

type StoredUser = AccountUser & {
  passwordHash: string;
  credentialVersion: number;
  accountClass: string;
  emailVerifiedAt: string | null;
};
type Session = {userId: string; version: number; expiresAt: number};
type RecoveryCodeRow = {userId: string; codeHash: string; usedAt: number | null};
type PasswordResetRow = {tokenHash: string; userId: string; expiresAt: number; usedAt: number | null};
const origin = 'http://localhost:5173';
const password = 'Cloudy mornings sound good';
const newPassword = 'A quieter evening playlist';
const credentials = {email: 'listener@example.test', displayName: 'Người nghe', password};

function openTestApp(options?: {sendResetMail?: PasswordResetMailer}) {
  const users = new Map<string, StoredUser>();
  const sessions = new Map<string, Session>();
  const recoveryCodes: RecoveryCodeRow[] = [];
  const passwordResets = new Map<string, PasswordResetRow>();
  const consent = new Set<string>();
  const telemetryWrites = new Map<string, {subjectKey: string; events: Array<Record<string, unknown>>}>();
  const activeUser = (digest: unknown) => {
    const session = sessions.get(String(digest));
    const user = session && users.get(session.userId);
    return user && session.expiresAt > Date.now() && session.version === user.credentialVersion ? user : undefined;
  };
  const addSession = (digest: unknown, user: StoredUser, expiresIn: unknown) => {
    sessions.set(String(digest), {userId: user.id, version: user.credentialVersion, expiresAt: Date.now() + Number(expiresIn) * 1_000});
  };
  const query: AccountQuery = async (sql, args = []) => {
    if (sql.startsWith('WITH new_user AS')) {
      const [email, name, hash, digest, expiry, old] = args;
      if ([...users.values()].some((user) => user.email === email)) return {rows: []};
      const user: StoredUser = {
        id: randomUUID(),
        email: String(email),
        displayName: String(name),
        passwordHash: String(hash),
        credentialVersion: 1,
        accountClass: 'unclassified',
        emailVerifiedAt: null,
      };
      users.set(user.id, user);
      addSession(digest, user, expiry);
      if (old) sessions.delete(String(old));
      return {rows: [user]};
    }
    if (sql.includes('FROM app.account_users WHERE email = $1')) {
      const user = [...users.values()].find((candidate) => candidate.email === args[0]);
      return {rows: user ? [user] : []};
    }
    if (sql.startsWith('WITH current_user_row AS')) {
      const [id, version, digest, expiry, old] = args;
      const user = users.get(String(id));
      if (!user || user.credentialVersion !== version) return {rows: []};
      addSession(digest, user, expiry);
      if (old) sessions.delete(String(old));
      return {rows: [{user_id: id}]};
    }
    if (sql.startsWith('WITH changed_user AS')) {
      const [hash, id, version, current, digest, expiry] = args;
      const user = activeUser(current);
      if (!user || user.id !== id || user.credentialVersion !== version) return {rows: []};
      user.passwordHash = String(hash);
      user.credentialVersion += 1;
      for (const [key, session] of sessions) if (session.userId === user.id) sessions.delete(key);
      for (const [key, row] of passwordResets) {
        if (row.userId === user.id && row.usedAt === null) passwordResets.delete(key);
      }
      addSession(digest, user, expiry);
      return {rows: [{user_id: user.id}]};
    }
    if (sql.includes('INSERT INTO app.account_recovery_codes')) {
      const [userId, tokenHash, hashes] = args as [string, string, string[]];
      const user = activeUser(tokenHash);
      if (!user || user.id !== userId) return {rows: [{count: 0}]};
      for (let idx = recoveryCodes.length - 1; idx >= 0; idx--) {
        if (recoveryCodes[idx].userId === userId) recoveryCodes.splice(idx, 1);
      }
      for (const codeHash of hashes) {
        recoveryCodes.push({userId, codeHash, usedAt: null});
      }
      return {rows: [{count: hashes.length}]};
    }
    if (sql.includes('JOIN app.account_recovery_codes AS rc')) {
      const [email, codeHash] = args as [string, string];
      const user = [...users.values()].find((candidate) => candidate.email === email);
      if (!user) return {rows: []};
      const match = recoveryCodes.find(
        (rc) => rc.userId === user.id && rc.codeHash === codeHash && rc.usedAt === null,
      );
      return {rows: match ? [user] : []};
    }
    if (sql.includes('WITH consumed_code AS')) {
      const [userId, codeHash, nextPasswordHash] = args as [string, string, string];
      const match = recoveryCodes.find(
        (rc) => rc.userId === userId && rc.codeHash === codeHash && rc.usedAt === null,
      );
      const user = users.get(userId);
      if (!match || !user) return {rows: []};
      match.usedAt = Date.now();
      user.passwordHash = nextPasswordHash;
      user.credentialVersion += 1;
      for (const [key, session] of sessions) if (session.userId === user.id) sessions.delete(key);
      for (const [key, row] of passwordResets) {
        if (row.userId === user.id && row.usedAt === null) passwordResets.delete(key);
      }
      return {rows: [{id: user.id}]};
    }
    if (sql.includes('INSERT INTO app.account_password_resets')) {
      const [userId, tokenHash, ttlSec] = args as [string, string, number];
      for (const [key, row] of passwordResets) {
        if (row.userId === userId && (row.expiresAt <= Date.now() || row.usedAt === null)) {
          passwordResets.delete(key);
        }
      }
      passwordResets.set(tokenHash, {
        tokenHash,
        userId,
        expiresAt: Date.now() + Number(ttlSec) * 1000,
        usedAt: null,
      });
      return {rows: []};
    }
    if (sql.includes('FROM app.account_password_resets AS pr')) {
      const [tokenHash] = args as [string];
      const row = passwordResets.get(tokenHash);
      if (!row || row.usedAt !== null || row.expiresAt <= Date.now()) return {rows: []};
      const user = users.get(row.userId);
      return {rows: user ? [user] : []};
    }
    if (sql.includes('WITH consumed_token AS')) {
      const [tokenHash, userId, nextPasswordHash] = args as [string, string, string];
      const row = passwordResets.get(tokenHash);
      const user = users.get(userId);
      if (!row || !user || row.userId !== userId || row.usedAt !== null || row.expiresAt <= Date.now()) {
        return {rows: []};
      }
      row.usedAt = Date.now();
      user.passwordHash = nextPasswordHash;
      user.credentialVersion += 1;
      for (const [key, session] of sessions) if (session.userId === user.id) sessions.delete(key);
      for (const [key, otherRow] of passwordResets) {
        if (otherRow.userId === user.id && key !== tokenHash && otherRow.usedAt === null) {
          passwordResets.delete(key);
        }
      }
      return {rows: [{id: user.id}]};
    }
    if (sql.startsWith('UPDATE app.account_users AS u SET display_name')) {
      const user = activeUser(args[1]);
      if (!user || user.id !== args[2]) return {rows: []};
      user.displayName = String(args[0]);
      return {rows: [user]};
    }
    if (sql.includes('JOIN app.account_sessions AS s ON s.user_id = u.id')) {
      const user = activeUser(args[0]);
      return {rows: user ? [user] : []};
    }
    if (sql.startsWith('DELETE FROM app.account_sessions WHERE token_hash')) {
      const user = activeUser(args[0]);
      if (!user || user.id !== args[1]) return {rows: []};
      sessions.delete(String(args[0]));
      return {rows: [{user_id: user.id}]};
    }
    if (sql.includes('LEFT JOIN app.account_telemetry_consent')) {
      const id = String(args[0]);
      const user = users.get(id);
      return {rows: user ? [{account_class: user.accountClass, enabled: consent.has(id)}] : []};
    }
    if (sql.includes('app.set_account_telemetry_consent')) {
      const id = String(args[0]);
      if (args[2]) consent.add(id);
      else consent.delete(id);
      return {rows: [{saved: consent.has(id)}]};
    }
    if (sql.includes('app.record_account_telemetry')) {
      const user = users.get(String(args[0]));
      if (!user || user.accountClass === 'unclassified') return {rows: [{accepted: 0, duplicates: 0, reason: 'account_not_eligible'}]};
      if (!consent.has(user.id)) return {rows: [{accepted: 0, duplicates: 0, reason: 'no_consent'}]};
      const events = JSON.parse(String(args[4])) as Array<Record<string, unknown>>;
      telemetryWrites.set(user.id, {subjectKey: String(args[3]), events});
      return {rows: [{accepted: events.length, duplicates: 0, reason: null}]};
    }
    if (sql.includes('app.erase_account_telemetry')) {
      consent.delete(String(args[0]));
      telemetryWrites.delete(String(args[0]));
      return {rows: []};
    }
    throw new Error(`Unexpected query in account tests: ${sql}`);
  };
  const app = createApp(
    {
      async ping() {},
      async insert() {throw new Error('Authenticated telemetry must use the consent-gated writer');},
      query
    },
    fetch,
    {sendResetMail: options?.sendResetMail},
  );
  return {app, users, sessions, recoveryCodes, passwordResets, telemetryWrites};
}

function authCookie(reply: {headers: {['set-cookie']?: string | string[]}}) {
  const value = reply.headers['set-cookie'];
  if (typeof value !== 'string') throw new Error('Expected a single session cookie');
  return value.split(';', 1)[0];
}

it('creates one account per normalized email and stores only the hashed credential and session token', async () => {
  const {app, users, sessions} = openTestApp();
  try {
    const register = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: {...credentials, email: ' Listener@EXAMPLE.test '}});
    expect(register.statusCode).toBe(201);
    expect(register.headers['cache-control']).toBe('no-store');
    expect(register.headers['set-cookie']).toEqual(expect.stringContaining('HttpOnly; SameSite=Strict'));
    const cookie = authCookie(register);
    const {user} = register.json();
    expect(user).toEqual({id: expect.any(String), email: credentials.email, displayName: credentials.displayName});
    expect(users.get(user.id)?.passwordHash).toMatch(/^argon2id-v1:/);
    expect(users.get(user.id)?.passwordHash).not.toContain(password);
    const token = cookie.slice(cookie.indexOf('=') + 1);
    expect(sessions.has(token)).toBe(false);
    expect(sessions.has(createHash('sha256').update(token).digest('hex'))).toBe(true);

    const duplicate = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.headers['set-cookie']).toBeUndefined();
    expect(users.size).toBe(1);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual({user, registrationInviteRequired: false});
    for (const session of sessions.values()) session.expiresAt = Date.now() - 1000;
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual({user: null, registrationInviteRequired: false});
  } finally {await app.close();}
});

it('changes only the signed-in profile and revokes previous sessions when the password changes', async () => {
  const {app} = openTestApp();
  try {
    const signIn = (email: string, secret: string, cookie?: string) => app.inject({method: 'POST', url: '/api/auth/login', headers: cookie ? {origin, cookie} : {origin}, payload: {email, password: secret}});
    const register = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    const first = authCookie(register);
    const scope = {'x-swmusic-account': register.json().user.id};
    const another = authCookie(await signIn(credentials.email, password));
    const rotatedLogin = authCookie(await signIn(credentials.email, password, another));
    expect(rotatedLogin).not.toBe(another);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: another}})).json().user).toBeNull();

    const profile = await app.inject({method: 'PATCH', url: '/api/auth/profile', headers: {origin, cookie: first, ...scope}, payload: {displayName: 'Người nghe mới', id: randomUUID(), email: 'someone-else@example.test'}});
    expect(profile.json().user).toEqual({...register.json().user, displayName: 'Người nghe mới'});
    const change = await app.inject({method: 'POST', url: '/api/auth/password', headers: {origin, cookie: first, ...scope}, payload: {currentPassword: password, newPassword}});
    expect(change.statusCode).toBe(204);
    const fresh = authCookie(change);
    expect(fresh).not.toBe(first);
    for (const revoked of [first, rotatedLogin]) {
      expect((await app.inject({url: '/api/auth/session', headers: {cookie: revoked}})).json().user).toBeNull();
    }
    expect((await signIn(credentials.email, password)).statusCode).toBe(401);
    expect((await signIn(credentials.email, newPassword)).statusCode).toBe(200);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: fresh}})).json()).toEqual({...profile.json(), registrationInviteRequired: false});

    const logout = await app.inject({method: 'POST', url: '/api/auth/logout', headers: {origin, cookie: fresh, ...scope}});
    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toEqual(expect.stringContaining('Max-Age=0'));
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: fresh}})).json()).toEqual({user: null, registrationInviteRequired: false});
  } finally {await app.close();}
});

it('leaves the newly signed-in account intact when another tab submits an account action', async () => {
  const {app} = openTestApp();
  try {
    const first = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    const current = await app.inject({
      method: 'POST', url: '/api/auth/register', headers: {origin, cookie: authCookie(first)},
      payload: {...credentials, email: 'second@example.test', displayName: 'Người nghe thứ hai'}
    });
    const cookie = authCookie(current);
    const headers = {origin, cookie, 'x-swmusic-account': first.json().user.id};
    const profile = await app.inject({method: 'PATCH', url: '/api/auth/profile', headers, payload: {displayName: 'Tên cũ'}});
    const change = await app.inject({method: 'POST', url: '/api/auth/password', headers, payload: {currentPassword: password, newPassword}});
    const logout = await app.inject({method: 'POST', url: '/api/auth/logout', headers});
    for (const response of [profile, change, logout]) {
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toBe('account_scope_changed');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    const noScope = await app.inject({method: 'POST', url: '/api/auth/logout', headers: {origin, cookie}});
    expect(noScope.statusCode).toBe(409);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual({...current.json(), registrationInviteRequired: false});
  } finally {await app.close();}
});

it('rejects account mutations from mismatched origins and responds safely to invalid or unavailable input', async () => {
  const app = createApp({async ping() {}, async insert() {return 0;}});
  try {
    const session = await app.inject('/api/auth/session');
    expect(session.json()).toEqual({user: null, registrationInviteRequired: false});
    const register = (headers: Record<string, string>, payload = credentials) => app.inject({method: 'POST', url: '/api/auth/register', headers, payload});
    expect((await register({})).statusCode).toBe(403);
    expect((await register({origin, 'sec-fetch-site': 'same-site'})).statusCode).toBe(403);
    expect((await register({host: 'localhost:5173', origin: 'http://127.0.0.1:5173'})).statusCode).toBe(403);
    expect((await register({origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-origin'}, {...credentials, password: 'short'})).statusCode).toBe(400);
    expect((await register({origin: 'http://127.0.0.1:5180', 'sec-fetch-site': 'same-origin'})).statusCode).toBe(403);
    expect((await register({origin}, {...credentials, password: 'short'})).statusCode).toBe(400);
    expect((await register({origin})).statusCode).toBe(503);
  } finally {await app.close();}
});

it('returns one login error for unknown and wrong credentials and limits attempts across IPs', async () => {
  const {app} = openTestApp();
  try {
    const register = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    expect(register.statusCode).toBe(201);
    const login = (email: string, index: number) => app.inject({method: 'POST', url: '/api/auth/login', headers: {origin}, remoteAddress: `127.0.0.${index + 1}`, payload: {email, password: 'A different wrong password'}});
    const missing = await login('missing@example.test', 32);
    for (let attempt = 0; attempt < 8; attempt++) {
      const failed = await login(attempt % 2 ? credentials.email.toUpperCase() : credentials.email, attempt);
      expect(failed.statusCode).toBe(401);
      expect(failed.json()).toEqual(missing.json());
      expect(failed.headers['set-cookie']).toBeUndefined();
    }
    const limited = await login(credentials.email, 9);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await login('another@example.test', 9)).statusCode).toBe(401);
  } finally {await app.close();}
});

it('limits login attempts to one IP and uses a secure host-only cookie in production', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('WEB_ORIGIN', 'https://music.example.test');
  const {app} = openTestApp();
  try {
    const headers = {origin: 'https://music.example.test'};
    const register = await app.inject({method: 'POST', url: '/api/auth/register', headers, payload: credentials});
    expect(register.statusCode).toBe(201);
    expect(register.headers['set-cookie']).toMatch(/^__Host-swmusic_session=[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
    for (let attempt = 0; attempt < 13; attempt++) {
      const response = await app.inject({method: 'POST', url: '/api/auth/login', headers, payload: {email: `unregistered-${attempt}@example.test`, password}});
      expect(response.statusCode).toBe(attempt < 12 ? 401 : 429);
    }
  } finally {await app.close(); vi.unstubAllEnvs();}
});

it('binds telemetry to the active account, requires versioned consent and supports withdrawal and erasure', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('WEB_ORIGIN', 'https://music.example.test');
  vi.stubEnv('TELEMETRY_HMAC_KEY', '42'.repeat(32));
  vi.stubEnv('TELEMETRY_HMAC_KEY_VERSION', 'test-v1');
  const {app, users, telemetryWrites} = openTestApp();
  const origin = 'https://music.example.test';
  const url = '/api/account/telemetry';
  const policyVersion = 'telemetry-v1';
  try {
    const register = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: credentials
    });
    expect(register.statusCode).toBe(201);
    const cookie = authCookie(register);
    const {user} = register.json();
    const headers = {origin, cookie, 'x-swmusic-account': user.id};
    const consent = (enabled: boolean, version = policyVersion) =>
      app.inject({method: 'PUT', url, headers, payload: {enabled, policyVersion: version}});

    const testEvent = {
      event_id: randomUUID(),
      schema_version: '0.1',
      occurred_at: new Date().toISOString(),
      client_monotonic_ms: 1200,
      tab_id: randomUUID(),
      sequence_no: 1,
      anonymous_id: randomUUID(),
      user_id: null,
      play_id: randomUUID(),
      provider: 'audius',
      provider_track_id: 'rbJ25aY',
      environment: 'production',
      user_group: 'external',
      is_synthetic: false,
      event_type: 'play_started',
      payload: {position_ms: 0, cumulative_playing_ms: 0}
    };

    const send = (requestHeaders: Record<string, string> = headers) =>
      app.inject({method: 'POST', url: '/api/events', headers: requestHeaders, payload: {events: [testEvent]}});
    const untouched = await app.inject({url, headers});
    expect(untouched.headers['cache-control']).toBe('no-store');
    expect(untouched.json()).toEqual({enabled: false, policyVersion, eligible: false});
    expect((await consent(true)).statusCode).toBe(409);
    expect((await send()).json()).toEqual({accepted: 0, duplicates: 0, reason: 'account_not_eligible'});
    expect((await send({origin})).statusCode).toBe(401);
    expect((await send({...headers, 'x-swmusic-account': randomUUID()})).statusCode).toBe(409);

    users.get(user.id)!.accountClass = 'external';
    expect((await consent(true, 'outdated')).statusCode).toBe(400);
    expect((await send()).json()).toEqual({accepted: 0, duplicates: 0, reason: 'no_consent'});
    expect((await consent(true)).json()).toEqual({enabled: true, policyVersion, eligible: true});
    expect((await send()).json()).toEqual({accepted: 1, duplicates: 0});
    const stored = telemetryWrites.get(user.id);
    expect(stored?.subjectKey).toMatch(/^test-v1:[a-f0-9]{64}$/);
    expect(stored?.events[0]).not.toHaveProperty('user_id');
    expect(stored?.events[0]).not.toHaveProperty('anonymous_id');
    for (const key of ['event_id', 'play_id', 'tab_id'] as const) expect(stored?.events[0][key]).not.toBe(testEvent[key]);
    expect((await consent(false)).json()).toEqual({enabled: false, policyVersion, eligible: true});
    expect((await send()).json()).toEqual({accepted: 0, duplicates: 0, reason: 'no_consent'});
    expect((await app.inject({method: 'DELETE', url, headers: {origin}})).statusCode).toBe(401);
    expect((await app.inject({method: 'DELETE', url, headers: {...headers, 'x-swmusic-account': randomUUID()}})).statusCode).toBe(409);
    expect((await app.inject({method: 'DELETE', url, headers})).statusCode).toBe(204);
    expect(telemetryWrites.has(user.id)).toBe(false);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
  }
});

it('accepts 10-character passwords, rejects 9-character passwords, and allows same-origin LAN dev mutations only on the allowed port', async () => {
  const {app} = openTestApp();
  const lanOrigin = 'http://192.168.1.25:5173';
  const strong10A = 'NhacHay!26';
  const strong10B = 'GiaiDieu#8';
  try {
    const tooShort = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {...credentials, email: 'short9@example.test', password: 'NhacHay!2'}
    });
    expect(tooShort.statusCode).toBe(400);
    expect(tooShort.json().message).toContain('10 đến 128 ký tự');

    const minValid = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {...credentials, email: 'valid10@example.test', password: strong10A}
    });
    expect(minValid.statusCode).toBe(201);
    const cookie = authCookie(minValid);
    const scope = {'x-swmusic-account': minValid.json().user.id};

    const badChange = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: {origin, cookie, ...scope},
      payload: {currentPassword: strong10A, newPassword: 'MatKhau#8'}
    });
    expect(badChange.statusCode).toBe(400);

    const okChange = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: {origin, cookie, ...scope},
      payload: {currentPassword: strong10A, newPassword: strong10B}
    });
    expect(okChange.statusCode).toBe(204);

    // LAN dev origin requires sec-fetch-site: same-origin and exact matching port (:5173)
    const lanNoFetchSite = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: lanOrigin},
      payload: {...credentials, email: 'lan-blocked@example.test', password: strong10A}
    });
    expect(lanNoFetchSite.statusCode).toBe(403);

    const lanWrongPort = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: 'http://192.168.1.25:5180', 'sec-fetch-site': 'same-origin'},
      payload: {...credentials, email: 'lan-port@example.test', password: strong10A}
    });
    expect(lanWrongPort.statusCode).toBe(403);

    const lanAllowed = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: lanOrigin, 'sec-fetch-site': 'same-origin'},
      payload: {...credentials, email: 'lan-ok@example.test', password: strong10A}
    });
    expect(lanAllowed.statusCode).toBe(201);
  } finally {
    await app.close();
  }

  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('WEB_ORIGIN', 'http://localhost:5173');
  const prod = openTestApp();
  try {
    const blockedInProd = await prod.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: lanOrigin, 'sec-fetch-site': 'same-origin'},
      payload: {...credentials, email: 'lan-prod@example.test', password: strong10A}
    });
    expect(blockedInProd.statusCode).toBe(403);
  } finally {
    await prod.app.close();
    vi.unstubAllEnvs();
  }
});

it('evicts the least-recently-used key in createLoginLimit at capacity without locking out new users', async () => {
  const {createLoginLimit} = await import('../apps/api/src/accounts');
  const limit = createLoginLimit(3);

  expect(limit('user-a').retryAfter).toBeUndefined();
  expect(limit('user-b').retryAfter).toBeUndefined();
  expect(limit('user-c').retryAfter).toBeUndefined();

  // Touch user-a so user-b becomes the oldest LRU key
  expect(limit('user-a').retryAfter).toBeUndefined();

  // New user-d arrives when map is at capacity (3): must NOT return retryAfter; evicts user-b instead
  expect(limit('user-d').retryAfter).toBeUndefined();

  // Exhaust user-a up to 8 attempts (already at 2 attempts -> 6 more allowed, 9th blocked)
  for (let i = 0; i < 6; i++) {
    expect(limit('user-a').retryAfter).toBeUndefined();
  }
  expect(limit('user-a').retryAfter).toBeGreaterThan(0);

  // Evicted user-b starts fresh with 0 attempts instead of being locked
  expect(limit('user-b').retryAfter).toBeUndefined();
});

it('removes inline expired-session DELETE from /register and /login and prunes expired sessions in bounded PK batches', async () => {
  const {pruneExpiredSessions} = await import('../apps/api/src/accounts');
  const observedQueries: string[] = [];

  // Verify SQL executed by /api/auth/register and /api/auth/login has zero `expires_at <= now()` inline DELETE
  const users = new Map<string, StoredUser>();
  const sessions = new Map<string, Session>();
  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql, args = []) {
      observedQueries.push(sql);
      if (sql.startsWith('WITH new_user AS')) {
        const [email, name, hash, digest, expiry] = args;
        const user: StoredUser = {
          id: randomUUID(),
          email: String(email),
          displayName: String(name),
          passwordHash: String(hash),
          credentialVersion: 1,
          accountClass: 'unclassified',
          emailVerifiedAt: null,
        };
        users.set(user.id, user);
        sessions.set(String(digest), {userId: user.id, version: 1, expiresAt: Date.now() + Number(expiry) * 1000});
        return {rows: [user]};
      }
      if (sql.includes('FROM app.account_users WHERE email = $1')) {
        const user = [...users.values()].find((u) => u.email === args[0]);
        return {rows: user ? [user] : []};
      }
      if (sql.startsWith('WITH current_user_row AS')) {
        const [id, version, digest, expiry] = args;
        const user = users.get(String(id));
        if (!user || user.credentialVersion !== version) return {rows: []};
        sessions.set(String(digest), {userId: user.id, version: user.credentialVersion, expiresAt: Date.now() + Number(expiry) * 1000});
        return {rows: [{user_id: id}]};
      }
      return {rows: []};
    },
  });

  try {
    const reg = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    expect(reg.statusCode).toBe(201);
    const log = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email: credentials.email, password: credentials.password},
    });
    expect(log.statusCode).toBe(200);

    for (const sql of observedQueries) {
      expect(sql).not.toMatch(/DELETE\s+FROM\s+app\.account_sessions\s+WHERE\s+expires_at\s*<=\s*now\(\)/i);
      expect(sql).not.toContain('expires_at <= now()');
    }

    // Verify pruneExpiredSessions deletes only expired sessions by PK token_hash up to batchLimit
    const now = Date.now();
    const sessionRows = new Map<string, {expiresAt: number}>([
      ['a'.repeat(64), {expiresAt: now - 30_000}],
      ['b'.repeat(64), {expiresAt: now - 20_000}],
      ['c'.repeat(64), {expiresAt: now - 10_000}],
      ['d'.repeat(64), {expiresAt: now + 60_000}], // active session
    ]);

    const pruneQuery: AccountQuery = async (sql, params = []) => {
      expect(sql).toContain('SELECT token_hash');
      expect(sql).toContain('FROM app.account_sessions');
      expect(sql).toContain('WHERE expires_at <= now()');
      expect(sql).toContain('LIMIT $1');
      expect(sql).toContain('WHERE s.token_hash = b.token_hash');
      const limit = Number(params[0]);
      const expiredKeys = [...sessionRows.entries()]
        .filter(([, row]) => row.expiresAt <= now)
        .sort((x, y) => x[1].expiresAt - y[1].expiresAt)
        .slice(0, limit)
        .map(([tokenHash]) => tokenHash);
      for (const key of expiredKeys) sessionRows.delete(key);
      return {rows: expiredKeys.map((token_hash) => ({token_hash}))};
    };

    expect(await pruneExpiredSessions(pruneQuery, 2)).toBe(2);
    expect(sessionRows.size).toBe(2);
    expect(sessionRows.has('c'.repeat(64))).toBe(true);
    expect(sessionRows.has('d'.repeat(64))).toBe(true);

    expect(await pruneExpiredSessions(pruneQuery, 2)).toBe(1);
    expect(sessionRows.size).toBe(1);
    expect(sessionRows.has('d'.repeat(64))).toBe(true); // active session untouched

    expect(await pruneExpiredSessions(pruneQuery, 2)).toBe(0);
    expect(sessionRows.has('d'.repeat(64))).toBe(true);
  } finally {
    await app.close();
  }
});

it('rejects common, repetitive, sequential, and email/name-matching weak passwords across register, password change, and reset', async () => {
  const {app, recoveryCodes} = openTestApp();
  try {
    const weakSamples = [
      '1234567890',
      'password123',
      'qwerty12345',
      'swmusic123',
      'aaaaaaaaaa',
      'abcdefghij',
      '9876543210',
      'MySecret_listener_99', // contains email local-part "listener"
      'MySecret_NguoiNghe_99', // contains folded displayName "Người nghe"
      'Người nghe 2026!', // contains displayName directly
    ];

    for (let i = 0; i < weakSamples.length; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        remoteAddress: `10.10.0.${i + 1}`,
        headers: {origin},
        payload: {...credentials, password: weakSamples[i]},
      });
      expect(res.statusCode, weakSamples[i]).toBe(400);
      expect(res.json().error, weakSamples[i]).toBe('weak_password');
    }

    // Register valid account, then verify /api/auth/password also blocks weak passwords
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: '10.10.1.1',
      headers: {origin},
      payload: credentials,
    });
    expect(reg.statusCode).toBe(201);
    const cookie = authCookie(reg);
    const scope = {'x-swmusic-account': reg.json().user.id};

    for (const badNew of ['password123', 'aaaaaaaaaa', 'listener#2026', 'NguoiNghe#2026']) {
      const changeRes = await app.inject({
        method: 'POST',
        url: '/api/auth/password',
        headers: {origin, cookie, ...scope},
        payload: {currentPassword: password, newPassword: badNew},
      });
      expect(changeRes.statusCode, badNew).toBe(400);
      expect(changeRes.json().error, badNew).toBe('weak_password');
    }

    // Generate recovery codes, then verify /api/auth/password-reset/confirm rejects weak password WITHOUT burning the code
    const regen = await app.inject({
      method: 'POST',
      url: '/api/auth/recovery-codes/regenerate',
      headers: {origin, cookie, ...scope},
      payload: {currentPassword: password},
    });
    expect(regen.statusCode).toBe(200);
    const firstCode = regen.json().recoveryCodes[0] as string;

    const weakReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {email: credentials.email, recoveryCode: firstCode, newPassword: 'NguoiNghe#2026'},
    });
    expect(weakReset.statusCode).toBe(400);
    expect(weakReset.json().error).toBe('weak_password');
    expect(recoveryCodes.every((rc) => rc.usedAt === null)).toBe(true);
  } finally {
    await app.close();
  }
});

it('generates 8 SHA-256 128-bit recovery codes, resets passwords single-use (bumping credential_version & revoking sessions), supports SMTP SHA-256 reset tokens, and enforces REQUIRE_EMAIL_VERIFICATION', async () => {
  const sentMails: Array<{to: string; token: string; resetUrl: string}> = [];
  const {app, users, sessions, recoveryCodes, passwordResets} = openTestApp({
    sendResetMail: async ({to, token, resetUrl}) => {
      sentMails.push({to, token, resetUrl});
    },
  });

  try {
    const reg = await app.inject({method: 'POST', url: '/api/auth/register', headers: {origin}, payload: credentials});
    expect(reg.statusCode).toBe(201);
    const userId = reg.json().user.id as string;
    const cookie1 = authCookie(reg);
    const scope = {'x-swmusic-account': userId};

    // Open a second active session on another device
    const login2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email: credentials.email, password},
    });
    const cookie2 = authCookie(login2);
    expect(sessions.size).toBe(2);

    // Wrong current password rejected on regenerate (403)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/recovery-codes/regenerate',
          headers: {origin, cookie: cookie1, ...scope},
          payload: {currentPassword: 'WrongCurrentPassword!1'},
        })
      ).statusCode,
    ).toBe(403);

    // Regenerate 8 SHA-256 recovery codes
    const regen1 = await app.inject({
      method: 'POST',
      url: '/api/auth/recovery-codes/regenerate',
      headers: {origin, cookie: cookie1, ...scope},
      payload: {currentPassword: password},
    });
    expect(regen1.statusCode).toBe(200);
    const codes1 = regen1.json().recoveryCodes as string[];
    expect(codes1).toHaveLength(8);
    expect(new Set(codes1).size).toBe(8);
    expect(recoveryCodes).toHaveLength(8);
    for (let i = 0; i < 8; i++) {
      const rawHex = codes1[i].replace(/-/g, '');
      expect(rawHex).toMatch(/^[A-F0-9]{32}$/); // 128-bit hex
      expect(recoveryCodes[i].codeHash).toBe(createHash('sha256').update(rawHex).digest('hex'));
      expect(recoveryCodes[i].codeHash).not.toContain('argon2');
    }

    // Regenerating again wipes the previous 8 codes and stores 8 new SHA-256 hashes
    const regen2 = await app.inject({
      method: 'POST',
      url: '/api/auth/recovery-codes/regenerate',
      headers: {origin, cookie: cookie1, ...scope},
      payload: {currentPassword: password},
    });
    const codes2 = regen2.json().recoveryCodes as string[];
    expect(codes2).toHaveLength(8);
    expect(recoveryCodes).toHaveLength(8);

    // Old code from first batch is no longer valid
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/confirm',
          headers: {origin},
          payload: {email: credentials.email, recoveryCode: codes1[0], newPassword},
        })
      ).statusCode,
    ).toBe(400);

    // Neutral anti-enumeration response when SMTP is NOT configured
    const reqKnownNoSmtp = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/request',
      headers: {origin},
      payload: {email: credentials.email},
    });
    const reqUnknownNoSmtp = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/request',
      headers: {origin},
      payload: {email: 'nobody@example.test'},
    });
    expect(reqKnownNoSmtp.statusCode).toBe(200);
    expect(reqKnownNoSmtp.json()).toEqual(reqUnknownNoSmtp.json());
    expect(reqKnownNoSmtp.json()).toMatchObject({ok: true, delivery: 'recovery_code', allowRecoveryCodeReset: true});

    // Reset password using codes2[0] (accepts lowercase & spaces/hyphens) -> increments credential_version, purges all sessions & pending password resets
    passwordResets.set('a'.repeat(64), {
      tokenHash: 'a'.repeat(64),
      userId,
      expiresAt: Date.now() + 600_000,
      usedAt: null,
    });
    const confirmCode = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {
        email: credentials.email.toUpperCase(),
        recoveryCode: `  ${codes2[0].toLowerCase()}  `,
        newPassword,
      },
    });
    expect(confirmCode.statusCode).toBe(200);
    expect(users.get(userId)?.credentialVersion).toBe(2);
    expect(sessions.size).toBe(0);
    expect(passwordResets.size).toBe(0);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: cookie1}})).json().user).toBeNull();
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: cookie2}})).json().user).toBeNull();

    // Re-using the exact same recovery code is rejected (single-use)
    const reuseCode = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {email: credentials.email, recoveryCode: codes2[0], newPassword: 'Yet another calm melody'},
    });
    expect(reuseCode.statusCode).toBe(400);
    expect(reuseCode.json().error).toBe('invalid_recovery_code');

    // SMTP token reset flow (24-byte random token hashed with SHA-256)
    vi.stubEnv('SMTP_HOST', 'smtp.swmusic.test');
    const reqKnownSmtp = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/request',
      headers: {origin},
      payload: {email: credentials.email},
    });
    const reqUnknownSmtp = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/request',
      headers: {origin},
      payload: {email: 'ghost@example.test'},
    });
    expect(reqKnownSmtp.statusCode).toBe(200);
    expect(reqKnownSmtp.json()).toEqual(reqUnknownSmtp.json());
    expect(sentMails).toHaveLength(1);
    const issuedToken = sentMails[0].token;
    const expectedResetHash = createHash('sha256').update(issuedToken).digest('hex');
    expect(passwordResets.has(expectedResetHash)).toBe(true);

    const siblingPendingHash = 'b'.repeat(64);
    passwordResets.set(siblingPendingHash, {
      tokenHash: siblingPendingHash,
      userId,
      expiresAt: Date.now() + 600_000,
      usedAt: null,
    });

    const thirdPassword = 'Midnight acoustic session #3';
    const confirmToken = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {token: issuedToken, newPassword: thirdPassword},
    });
    expect(confirmToken.statusCode).toBe(200);
    expect(users.get(userId)?.credentialVersion).toBe(3);
    expect(passwordResets.has(siblingPendingHash)).toBe(false);

    // Re-using the same reset token fails
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/confirm',
          headers: {origin},
          payload: {token: issuedToken, newPassword: 'Fourth valid melody #4'},
        })
      ).statusCode,
    ).toBe(400);

    // REQUIRE_EMAIL_VERIFICATION blocks unverified login (403 email_verification_required) and allows once verified
    vi.stubEnv('REQUIRE_EMAIL_VERIFICATION', 'true');
    const unverifiedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email: credentials.email, password: thirdPassword},
    });
    expect(unverifiedLogin.statusCode).toBe(403);
    expect(unverifiedLogin.json().error).toBe('email_verification_required');

    users.get(userId)!.emailVerifiedAt = new Date().toISOString();
    const verifiedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email: credentials.email, password: thirdPassword},
    });
    expect(verifiedLogin.statusCode).toBe(200);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
});

it('caps Argon2id concurrency and returns 503 auth_overloaded when waiting queue exceeds 32 requests', async () => {
  const {AuthOverloadedError, createArgon2Semaphore} = await import('../apps/api/src/accounts');

  // 1. Deterministic semaphore proof: maxConcurrency = 4, maxQueue = 32 -> 37th in-flight rejects with AuthOverloadedError
  const sem = createArgon2Semaphore(() => 4, 32);
  let activeNow = 0;
  let peakActive = 0;
  const resolvers: Array<() => void> = [];

  const tasks = Array.from({length: 36}, () =>
    sem.run(async () => {
      activeNow += 1;
      peakActive = Math.max(peakActive, activeNow);
      await new Promise<void>((resolve) => resolvers.push(resolve));
      activeNow -= 1;
      return 'done';
    }),
  );

  await new Promise((r) => setTimeout(r, 10));
  expect(sem.stats()).toEqual({active: 4, queued: 32, maxConcurrency: 4, maxQueue: 32});
  expect(peakActive).toBe(4);

  await expect(sem.run(async () => 'overflow')).rejects.toBeInstanceOf(AuthOverloadedError);

  while (resolvers.length > 0) {
    const batch = resolvers.splice(0, resolvers.length);
    for (const r of batch) r();
    await new Promise((res) => setTimeout(res, 5));
  }
  await Promise.all(tasks);
  expect(peakActive).toBe(4);
  expect(sem.stats().active).toBe(0);
  expect(sem.stats().queued).toBe(0);

  // 2. End-to-end Fastify HTTP proof: ARGON2_MAX_CONCURRENCY=1 + 36 simultaneous /api/auth/login -> overflow gets 503 auth_overloaded
  vi.stubEnv('ARGON2_MAX_CONCURRENCY', '1');
  const {app} = openTestApp();
  try {
    const burst = await Promise.all(
      Array.from({length: 36}, (_, idx) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/login',
          remoteAddress: `10.99.0.${idx + 1}`,
          headers: {origin},
          payload: {email: `user-${idx}@example.test`, password},
        }),
      ),
    );
    const overloaded = burst.filter((res) => res.statusCode === 503);
    const processed = burst.filter((res) => res.statusCode === 401);
    expect(overloaded.length).toBeGreaterThanOrEqual(1);
    expect(overloaded[0].json()).toEqual({
      error: 'auth_overloaded',
      message: 'Hệ thống xác thực đang bận, vui lòng thử lại sau giây lát.',
    });
    expect(overloaded.length + processed.length).toBe(36);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
}, 20_000);

it('enforces REGISTRATION_INVITE_CODE via timingSafeEqual SHA-256 comparison and exposes registrationInviteRequired on /api/auth/session', async () => {
  const {app} = openTestApp();
  try {
    // 1. Unset / blank -> registrationInviteRequired: false
    expect((await app.inject('/api/auth/session')).json()).toEqual({
      user: null,
      registrationInviteRequired: false,
    });

    // 2. Enabled -> registrationInviteRequired: true, missing or wrong inviteCode rejected with 403 invalid_invite_code
    vi.stubEnv('REGISTRATION_INVITE_CODE', '  SW-PRIVATE-2026  ');
    expect((await app.inject('/api/auth/session')).json()).toEqual({
      user: null,
      registrationInviteRequired: true,
    });

    const missingCode = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: '10.77.0.1',
      headers: {origin},
      payload: credentials,
    });
    expect(missingCode.statusCode).toBe(403);
    expect(missingCode.json()).toEqual({
      error: 'invalid_invite_code',
      message: 'Mã mời đăng ký không hợp lệ.',
    });

    const wrongCode = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: '10.77.0.2',
      headers: {origin},
      payload: {...credentials, inviteCode: 'WRONG-CODE'},
    });
    expect(wrongCode.statusCode).toBe(403);
    expect(wrongCode.json().error).toBe('invalid_invite_code');

    const validInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: '10.77.0.3',
      headers: {origin},
      payload: {...credentials, inviteCode: '  SW-PRIVATE-2026 '},
    });
    expect(validInvite.statusCode).toBe(201);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
});

it('accumulates multi-line SMTP EHLO responses to trigger STARTTLS and blocks cleartext AUTH PLAIN without STARTTLS on non-loopback hosts', async () => {
  const net = await import('node:net');
  const {sendPasswordResetSmtpMail} = await import('../apps/api/src/smtpMailer');

  // 1. Multi-line EHLO advertising 250-STARTTLS before 250 8BITMIME -> client MUST send STARTTLS
  const commandsWithStarttls: string[] = [];
  const starttlsServer = net.createServer((sock) => {
    sock.setEncoding('utf8');
    sock.write('220 smtp.swmusic.test ESMTP ready\r\n');
    let buf = '';
    sock.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\r\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        commandsWithStarttls.push(line);
        if (line.startsWith('EHLO')) {
          sock.write(
            [
              '250-smtp.swmusic.test Hello swmusic.local',
              '250-SIZE 35882577',
              '250-STARTTLS',
              '250 8BITMIME',
              '',
            ].join('\r\n'),
          );
        } else if (line === 'STARTTLS') {
          sock.write('220 2.0.0 Ready to start TLS\r\n');
          // End raw socket once STARTTLS negotiation command is verified
          sock.destroy();
        }
      }
    });
  });

  await new Promise<void>((resolve) => starttlsServer.listen(0, '127.0.0.1', () => resolve()));
  const starttlsPort = (starttlsServer.address() as import('node:net').AddressInfo).port;
  try {
    await expect(
      sendPasswordResetSmtpMail({
        config: {host: '127.0.0.1', port: starttlsPort, from: 'noreply@swmusic.local'},
        to: 'listener@example.test',
        displayName: 'Người nghe',
        resetUrl: 'http://localhost:5173/login?resetToken=test_token_1234567890',
        timeoutMs: 2000,
      }),
    ).rejects.toThrow();
    expect(commandsWithStarttls).toEqual(['EHLO swmusic.local', 'STARTTLS']);
  } finally {
    await new Promise<void>((resolve) => starttlsServer.close(() => resolve()));
  }

  // 2. Non-465 non-(localhost/127.0.0.1) host (127.0.0.2) without STARTTLS MUST throw and NEVER transmit AUTH PLAIN cleartext
  const commandsWithoutStarttls: string[] = [];
  const noTlsServer = net.createServer((sock) => {
    sock.setEncoding('utf8');
    sock.write('220 legacy.swmusic.test ESMTP\r\n');
    let buf = '';
    sock.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\r\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        commandsWithoutStarttls.push(line);
        if (line.startsWith('EHLO')) {
          sock.write(
            [
              '250-legacy.swmusic.test Hello',
              '250-PIPELINING',
              '250 8BITMIME',
              '',
            ].join('\r\n'),
          );
        }
      }
    });
  });

  await new Promise<void>((resolve) => noTlsServer.listen(0, '127.0.0.2', () => resolve()));
  const noTlsPort = (noTlsServer.address() as import('node:net').AddressInfo).port;
  try {
    await expect(
      sendPasswordResetSmtpMail({
        config: {
          host: '127.0.0.2',
          port: noTlsPort,
          user: 'mailer-user',
          pass: 'super-secret-smtp-pass',
          from: 'noreply@swmusic.local',
        },
        to: 'listener@example.test',
        displayName: 'Người nghe',
        resetUrl: 'http://localhost:5173/login?resetToken=test_token_1234567890',
        timeoutMs: 2000,
      }),
    ).rejects.toThrow(/Refusing cleartext SMTP AUTH without STARTTLS/);
    expect(commandsWithoutStarttls).toEqual(['EHLO swmusic.local']);
    expect(commandsWithoutStarttls.some((cmd) => cmd.startsWith('AUTH'))).toBe(false);
  } finally {
    await new Promise<void>((resolve) => noTlsServer.close(() => resolve()));
  }
});
