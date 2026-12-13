import {createHash, randomUUID} from 'node:crypto';
import {expect, it, vi} from 'vitest';
import {createApp} from '../apps/api/src/app';
import type {AccountQuery, AccountUser} from '../apps/api/src/accounts';

type StoredUser = AccountUser & {passwordHash: string; credentialVersion: number; accountClass: string};
type Session = {userId: string; version: number; expiresAt: number};
const origin = 'http://localhost:5173';
const password = 'Cloudy mornings sound good';
const newPassword = 'A quieter evening playlist';
const credentials = {email: 'listener@example.test', displayName: 'Người nghe', password};

function openTestApp() {
  const users = new Map<string, StoredUser>();
  const sessions = new Map<string, Session>();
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
      const user = {id: randomUUID(), email: String(email), displayName: String(name), passwordHash: String(hash), credentialVersion: 1, accountClass: 'unclassified'};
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
      addSession(digest, user, expiry);
      return {rows: [{user_id: user.id}]};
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
  const app = createApp({
    async ping() {},
    async insert() {throw new Error('Authenticated telemetry must use the consent-gated writer');},
    query
  });
  return {app, users, sessions, telemetryWrites};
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
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual({user});
    for (const session of sessions.values()) session.expiresAt = Date.now() - 1000;
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual({user: null});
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
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: fresh}})).json()).toEqual(profile.json());

    const logout = await app.inject({method: 'POST', url: '/api/auth/logout', headers: {origin, cookie: fresh, ...scope}});
    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toEqual(expect.stringContaining('Max-Age=0'));
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: fresh}})).json()).toEqual({user: null});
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
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json()).toEqual(current.json());
  } finally {await app.close();}
});

it('rejects account mutations from mismatched origins and responds safely to invalid or unavailable input', async () => {
  const app = createApp({async ping() {}, async insert() {return 0;}});
  try {
    const session = await app.inject('/api/auth/session');
    expect(session.json()).toEqual({user: null});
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
  try {
    const tooShort = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {...credentials, email: 'short9@example.test', password: '123456789'}
    });
    expect(tooShort.statusCode).toBe(400);
    expect(tooShort.json().message).toContain('10 đến 128 ký tự');

    const minValid = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {...credentials, email: 'valid10@example.test', password: '1234567890'}
    });
    expect(minValid.statusCode).toBe(201);
    const cookie = authCookie(minValid);
    const scope = {'x-swmusic-account': minValid.json().user.id};

    const badChange = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: {origin, cookie, ...scope},
      payload: {currentPassword: '1234567890', newPassword: 'abcdefghi'}
    });
    expect(badChange.statusCode).toBe(400);

    const okChange = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: {origin, cookie, ...scope},
      payload: {currentPassword: '1234567890', newPassword: 'abcdefghij'}
    });
    expect(okChange.statusCode).toBe(204);

    // LAN dev origin requires sec-fetch-site: same-origin and exact matching port (:5173)
    const lanNoFetchSite = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: lanOrigin},
      payload: {...credentials, email: 'lan-blocked@example.test', password: '1234567890'}
    });
    expect(lanNoFetchSite.statusCode).toBe(403);

    const lanWrongPort = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: 'http://192.168.1.25:5180', 'sec-fetch-site': 'same-origin'},
      payload: {...credentials, email: 'lan-port@example.test', password: '1234567890'}
    });
    expect(lanWrongPort.statusCode).toBe(403);

    const lanAllowed = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin: lanOrigin, 'sec-fetch-site': 'same-origin'},
      payload: {...credentials, email: 'lan-ok@example.test', password: '1234567890'}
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
      payload: {...credentials, email: 'lan-prod@example.test', password: '1234567890'}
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
  const base = openTestApp();
  const originalQuery = (base.app as unknown as Record<string, unknown>);
  void originalQuery;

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
    await base.app.close();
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
