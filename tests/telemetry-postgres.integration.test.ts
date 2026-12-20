import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {bundledIncompetechStream, type ListeningEvent} from '@swmusic/contracts';
import {pruneExpiredPasswordResets, pruneExpiredSessions} from '../apps/api/src/accounts';
import {createApp} from '../apps/api/src/app';
import {pruneYoutubeSearchCache} from '../apps/api/src/youtubeSearchCache';

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const origin = 'https://music.example.test';
const consentUrl = '/api/account/telemetry';
const trackId = 'USUAN2500001';
const trackDuration = 245_064;
const keyVersion = 'integration-v1';

function playback(occurredAt: Date): ListeningEvent[] {
  const session = {
    schema_version: '0.1',
    tab_id: randomUUID(),
    anonymous_id: randomUUID(),
    user_id: null,
    play_id: randomUUID(),
    provider: 'incompetech',
    provider_track_id: trackId,
    environment: 'production',
    user_group: 'internal_dogfood',
    is_synthetic: false,
    data_origin: 'internal_dogfood'
  } as const;
  const position = {position_ms: trackDuration, cumulative_playing_ms: trackDuration};
  return [
    {...session, event_id: randomUUID(), sequence_no: 1, client_monotonic_ms: 1000,
      occurred_at: occurredAt.toISOString(), event_type: 'play_requested',
      payload: {context_type: 'home_shelf', context_id: 'open_music', track_duration_ms: trackDuration}},
    {...session, event_id: randomUUID(), sequence_no: 2, client_monotonic_ms: 1500,
      occurred_at: new Date(occurredAt.getTime() + 500).toISOString(), event_type: 'play_started',
      payload: {position_ms: 0, cumulative_playing_ms: 0}},
    {...session, event_id: randomUUID(), sequence_no: 3, client_monotonic_ms: 1500 + trackDuration,
      occurred_at: new Date(occurredAt.getTime() + 500 + trackDuration).toISOString(), event_type: 'play_ended',
      payload: {...position, reason: 'natural_end'}}
  ];
}

// The suite uses only an explicitly supplied, migrated PostgreSQL test database.
// Each scenario shares a transaction across API calls and always rolls it back.
describe.skipIf(!testDatabaseUrl)('telemetry consent with PostgreSQL', () => {
  let pool: pg.Pool;
  let connection: pg.PoolClient | undefined;
  let application: ReturnType<typeof createApp> | undefined;
  let app: ReturnType<typeof createApp>;
  let client: pg.PoolClient;

  beforeAll(() => {
    pool = new pg.Pool({connectionString: testDatabaseUrl, connectionTimeoutMillis: 5000});
  });

  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('WEB_ORIGIN', origin);
    vi.stubEnv('TRUST_PROXY', 'false');
    vi.stubEnv('TRUSTED_PROXY_CIDRS', '');
    vi.stubEnv('TELEMETRY_HMAC_KEY', randomBytes(32).toString('hex'));
    vi.stubEnv('TELEMETRY_HMAC_KEY_VERSION', keyVersion);
    client = connection = await pool.connect();
    await client.query('BEGIN');
    app = application = createApp({
      ping: async () => {await client.query('SELECT 1');},
      query: (sql, params) => client.query(sql, params),
      insert: async () => {throw new Error('Production must persist through account consent.');}
    });
  });

  afterEach(async () => {
    try {
      await application?.close();
    } finally {
      try {
        await connection?.query('ROLLBACK');
      } finally {
        connection?.release();
        connection = undefined;
        application = undefined;
        vi.unstubAllEnvs();
      }
    }
  });

  afterAll(async () => {await pool?.end();});

  type Scope = {origin: string; cookie: string; 'x-swmusic-account': string};

  async function register(): Promise<Scope> {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register', headers: {origin},
      payload: {email: `telemetry-${randomUUID()}@example.test`, displayName: 'Telemetry integration', password: randomUUID()}
    });
    expect(response.statusCode, response.body).toBe(201);
    const session = response.headers['set-cookie'];
    expect(session).toMatch(/^__Host-swmusic_session=.*; Secure$/);
    return {origin, cookie: String(session).split(';')[0], 'x-swmusic-account': response.json().user.id};
  }

  async function classify(scope: Scope, accountClass: 'external' | 'internal') {
    await client.query('UPDATE app.account_users SET account_class = $1 WHERE id = $2',
      [accountClass, scope['x-swmusic-account']]);
  }

  function consent(headers: Scope, enabled: boolean) {
    return app.inject({method: 'PUT', url: consentUrl, headers, payload: {enabled, policyVersion: 'telemetry-v1'}});
  }

  function send(headers: Scope, events: ListeningEvent[]) {
    return app.inject({method: 'POST', url: '/api/events', headers, payload: {events}});
  }

  async function expectCollected(headers: Scope, events: ListeningEvent[], result: {accepted: number; duplicates: number; reason?: string}) {
    const response = await send(headers, events);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual(result);
  }

  async function playbackNow() {
    const {rows: [row]} = await client.query<{occurred_at: Date}>(
      "SELECT clock_timestamp() + interval '10 milliseconds' AS occurred_at");
    return playback(row.occurred_at);
  }

  it('gates catalog playback by consent, pseudonymizes and deduplicates events, then erases only the owner raw and facts', async () => {
    const availability = await app.inject(`/api/tracks/availability?provider=incompetech&id=incompetech%3A${trackId}`);
    expect(availability.statusCode, availability.body).toBe(200);
    expect(availability.json()).toMatchObject({stream_url: bundledIncompetechStream(trackId), analytics_allowed: true});

    const external = await register();
    const internal = await register();
    const beforeGrant = playback(new Date('2020-01-01T00:00:00Z')).slice(0, 1);
    expect((await consent(external, true)).statusCode).toBe(409);
    await expectCollected(external, beforeGrant, {accepted: 0, duplicates: 0, reason: 'account_not_eligible'});

    await classify(external, 'external');
    await classify(internal, 'internal');
    await expectCollected(external, beforeGrant, {accepted: 0, duplicates: 0, reason: 'no_consent'});
    for (const account of [external, internal]) {
      const response = await consent(account, true);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual({enabled: true, eligible: true, policyVersion: 'telemetry-v1'});
    }

    await expectCollected(external, beforeGrant, {accepted: 0, duplicates: 0});
    const externalPlayback = await playbackNow();
    const [startRequest] = externalPlayback;
    const excluded = {...startRequest, event_id: randomUUID(), play_id: randomUUID(), provider_track_id: 'USUAN2400001'};
    await expectCollected(external, [excluded], {accepted: 0, duplicates: 0});
    const synthetic = await send(external, [{...startRequest, is_synthetic: true, data_origin: 'synthetic'}]);
    expect(synthetic.statusCode).toBe(400);
    expect(synthetic.json().error).toBe('Synthetic events are not accepted in production');

    await expectCollected(external, externalPlayback, {accepted: 3, duplicates: 0});
    await expectCollected(external, externalPlayback, {accepted: 0, duplicates: 3});
    await expectCollected(internal, await playbackNow(), {accepted: 3, duplicates: 0});

    const ownerIds = [external['x-swmusic-account'], internal['x-swmusic-account']];
    const {rows: keys} = await client.query<{account_id: string; subject_key: string}>(
      'SELECT account_id, subject_key FROM app.account_telemetry_keys WHERE account_id = ANY($1::uuid[])', [ownerIds]);
    const externalKey = keys.find(({account_id}) => account_id === ownerIds[0])?.subject_key;
    const internalKey = keys.find(({account_id}) => account_id === ownerIds[1])?.subject_key;
    expect(externalKey).toMatch(/^integration-v1:[a-f0-9]{64}$/);
    expect(internalKey).toMatch(/^integration-v1:[a-f0-9]{64}$/);
    expect(externalKey).not.toBe(internalKey);

    const raw = await client.query<{body: Record<string, unknown>}>(
      "SELECT body FROM telemetry.events WHERE body->>'analytics_user_key' = $1 ORDER BY sequence_no", [externalKey]);
    expect(raw.rows).toHaveLength(3);
    for (const [index, {body}] of raw.rows.entries()) {
      expect(body).toMatchObject({data_origin: 'real_beta', user_group: 'external', environment: 'production'});
      expect(body).not.toHaveProperty('user_id');
      expect(body).not.toHaveProperty('anonymous_id');
      for (const id of ['event_id', 'play_id', 'tab_id'] as const) expect(body[id]).not.toBe(externalPlayback[index][id]);
    }
    const {rows: internalOrigins} = await client.query(
      "SELECT DISTINCT body->>'data_origin' AS data_origin FROM telemetry.events WHERE body->>'analytics_user_key' = $1", [internalKey]);
    expect(internalOrigins).toEqual([{data_origin: 'internal_dogfood'}]);

    const reduceSql = await readFile(new URL('../data/sql/reduce_fact_playback.sql', import.meta.url), 'utf8');
    await client.query('SELECT pg_advisory_xact_lock(383512711, 1)');
    await client.query(reduceSql);
    const fact = await client.query(
      'SELECT data_origin, provider_track_id, ttfa_ms, is_completed FROM dw.fact_playback WHERE pseudonymous_user_key = $1', [externalKey]);
    expect(fact.rows).toEqual([{data_origin: 'real_beta', provider_track_id: trackId, ttfa_ms: 500, is_completed: true}]);

    const disabled = await consent(external, false);
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toMatchObject({enabled: false});
    await expectCollected(external, await playbackNow(), {accepted: 0, duplicates: 0, reason: 'no_consent'});
    const erased = await app.inject({method: 'DELETE', url: consentUrl, headers: external});
    expect(erased.statusCode, erased.body).toBe(204);
    await client.query(reduceSql);

    const counts = await client.query(`
      SELECT
        (SELECT count(*)::int FROM telemetry.events WHERE body->>'analytics_user_key' = $1) AS raw,
        (SELECT count(*)::int FROM dw.fact_playback WHERE pseudonymous_user_key = $1) AS facts,
        (SELECT count(*)::int FROM app.account_telemetry_keys WHERE subject_key = $1) AS keys,
        (SELECT count(*)::int FROM telemetry.events WHERE body->>'analytics_user_key' = $2) AS internal_raw,
        (SELECT count(*)::int FROM dw.fact_playback WHERE pseudonymous_user_key = $2) AS internal_facts
    `, [externalKey, internalKey]);
    expect(counts.rows).toEqual([{raw: 0, facts: 0, keys: 0, internal_raw: 3, internal_facts: 1}]);
    await expectCollected(external, await playbackNow(), {accepted: 0, duplicates: 0, reason: 'no_consent'});
  }, 15_000);

  it('rejects a changed HMAC key under the active version without persisting data', async () => {
    const external = await register();
    await classify(external, 'external');
    expect((await consent(external, true)).statusCode).toBe(200);
    const [requested] = await playbackNow();
    await expectCollected(external, [requested], {accepted: 1, duplicates: 0});
    vi.stubEnv('TELEMETRY_HMAC_KEY', randomBytes(32).toString('hex'));

    const conflict = await send(external, (await playbackNow()).slice(0, 1));
    expect(conflict.statusCode).toBe(503);
    expect(conflict.json()).toEqual({error: 'telemetry_unavailable'});
    const persisted = await client.query(`
      SELECT count(t.event_id)::int AS events, count(DISTINCT k.subject_key)::int AS keys
      FROM app.account_telemetry_keys k
      LEFT JOIN telemetry.events t ON t.body->>'analytics_user_key' = k.subject_key
      WHERE k.account_id = $1 AND k.key_version = $2
    `, [external['x-swmusic-account'], keyVersion]);
    expect(persisted.rows).toEqual([{events: 1, keys: 1}]);
  });

  it('censors an inactive play outside the replay window without moving the watermark back', async () => {
    const external = await register();
    await classify(external, 'external');
    expect((await consent(external, true)).statusCode).toBe(200);
    const events = (await playbackNow()).slice(0, 2);
    await expectCollected(external, events, {accepted: 2, duplicates: 0});

    const {rows: [{subject_key: subjectKey}]} = await client.query<{subject_key: string}>(
      'SELECT subject_key FROM app.account_telemetry_keys WHERE account_id = $1 AND key_version = $2',
      [external['x-swmusic-account'], keyVersion],
    );
    await client.query(`
      UPDATE telemetry.events SET received_at = now() - INTERVAL '20 minutes'
      WHERE body->>'analytics_user_key' = $1`, [subjectKey]);
    const reduceSql = await readFile(new URL('../data/sql/reduce_fact_playback.sql', import.meta.url), 'utf8');
    await client.query('SELECT pg_advisory_xact_lock(383512711, 1)');
    await client.query(reduceSql);
    const readOutcome = () => client.query(
      'SELECT outcome_status, is_finalized FROM dw.fact_playback WHERE pseudonymous_user_key = $1', [subjectKey],
    );
    expect((await readOutcome()).rows).toEqual([{outcome_status: 'pending', is_finalized: false}]);

    // Simulate another reducer run after this player timed out and newer traffic moved the watermark.
    await client.query(`
      UPDATE telemetry.events SET received_at = now() - INTERVAL '31 minutes'
      WHERE body->>'analytics_user_key' = $1`, [subjectKey]);
    await client.query(`
      UPDATE dw.fact_playback SET last_event_received_at = now() - INTERVAL '31 minutes'
      WHERE pseudonymous_user_key = $1`, [subjectKey]);
    await client.query(`
      UPDATE dw.etl_watermarks SET last_received_at = now() - INTERVAL '2 minutes'
      WHERE job_name = 'reduce_fact_playback'`);

    await client.query(reduceSql);
    expect((await readOutcome()).rows).toEqual([{outcome_status: 'censored', is_finalized: false}]);
    const watermark = await client.query(`
      SELECT last_received_at = now() - INTERVAL '2 minutes' AS unchanged
      FROM dw.etl_watermarks WHERE job_name = 'reduce_fact_playback'`);
    expect(watermark.rows).toEqual([{unchanged: true}]);
  });

  it('persists account playlists on PostgreSQL with IDOR isolation, DB hard caps, batch session pruning, and concurrent ListenBrainz MV refresh', async () => {
    const ownerA = await register();
    const ownerB = await register();

    // 1. Account Playlists CRUD + YouTube compliance lock + IDOR isolation
    const created = await app.inject({
      method: 'POST',
      url: '/api/account/playlists',
      headers: ownerA,
      payload: {
        id: 'pl_pg_1',
        name: 'Postgres Playlist A',
        description: 'Kiểm định trực tiếp trên PostgreSQL',
        videos: [
          {
            id: 'zepHPnUDROE',
            provider: 'youtube',
            youtube_id: 'zepHPnUDROE',
            title: 'Từng Quen',
            artist: 'Wren Evans',
            duration_ms: 176_000,
            streamable: true,
            analytics_allowed: true,
          },
        ],
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().playlist.videos[0]).toMatchObject({
      id: 'zepHPnUDROE',
      provider: 'youtube',
      streamable: false,
      analytics_allowed: false,
    });

    // Account B cannot read, PATCH, or DELETE Account A's playlist
    expect((await app.inject({url: '/api/account/playlists', headers: ownerB})).json().playlists).toEqual([]);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/account/playlists/pl_pg_1',
          headers: ownerB,
          payload: {name: 'IDOR Attempt'},
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({method: 'DELETE', url: '/api/account/playlists/pl_pg_1', headers: ownerB})).statusCode,
    ).toBe(404);

    // DB-level CHECK rejects > 16 KB item metadata & trigger rejects > 100 playlists even on direct SQL INSERT
    await client.query('SAVEPOINT sp_oversize');
    await expect(
      client.query(
        `INSERT INTO app.account_playlist_items (account_id, playlist_id, position, item_id, track_json)
         VALUES ($1, 'pl_pg_1', 1, 'zepHPnUDROE', jsonb_build_object('id', 'zepHPnUDROE', 'provider', 'youtube', 'streamable', false, 'analytics_allowed', false, 'pad', repeat('x', 16400)))`,
        [ownerA['x-swmusic-account']],
      ),
    ).rejects.toThrow();
    await client.query('ROLLBACK TO SAVEPOINT sp_oversize');

    for (let idx = 2; idx <= 100; idx++) {
      await client.query(
        `INSERT INTO app.account_playlists (account_id, playlist_id, name, sort_order) VALUES ($1, $2, $3, $4)`,
        [ownerA['x-swmusic-account'], `pl_pg_${idx}`, `PL ${idx}`, idx],
      );
    }
    const over100Api = await app.inject({
      method: 'POST',
      url: '/api/account/playlists',
      headers: ownerA,
      payload: {id: 'pl_pg_101', name: 'PL 101'},
    });
    expect(over100Api.statusCode).toBe(409);

    await client.query('SAVEPOINT sp_over100');
    await expect(
      client.query(
        `INSERT INTO app.account_playlists (account_id, playlist_id, name, sort_order) VALUES ($1, 'pl_pg_raw_101', 'Raw 101', 101)`,
        [ownerA['x-swmusic-account']],
      ),
    ).rejects.toThrow(/account_playlists_limit_exceeded/);
    await client.query('ROLLBACK TO SAVEPOINT sp_over100');

    // 2. Bounded PK session pruning on real app.account_sessions
    const userId = ownerA['x-swmusic-account'];
    for (let idx = 0; idx < 3; idx++) {
      const tokenHash = `${idx}`.repeat(64).slice(0, 64);
      await client.query(
        `INSERT INTO app.account_sessions (token_hash, user_id, credential_version, created_at, expires_at)
         VALUES ($1, $2, 1, now() - INTERVAL '2 days', now() - INTERVAL '1 hour')`,
        [tokenHash, userId],
      );
    }
    const prunedFirst = await pruneExpiredSessions((sql, params) => client.query(sql, params), 2);
    expect(prunedFirst).toBe(2);
    const prunedSecond = await pruneExpiredSessions((sql, params) => client.query(sql, params), 2);
    expect(prunedSecond).toBe(1);
    // Active session for ownerA is still valid
    expect((await app.inject({url: '/api/auth/session', headers: {cookie: ownerA.cookie}})).json().user.id).toBe(userId);

    // 3. REFRESH MATERIALIZED VIEW CONCURRENTLY works cleanly on separate connection
    await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY dw.mv_lb_w1_cohort_retention');
    await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY dw.mv_lb_user_behavioral_segments');
  });

  it('Batch 8A-2 Postgres integration: enforces 022_account_recovery schema, SHA-256 recovery codes & reset tokens, credential_version session revocation, weak password guard, REGISTRATION_INVITE_CODE, and REQUIRE_EMAIL_VERIFICATION', async () => {
    const email = `recovery-${randomUUID()}@example.test`;
    const initialPassword = `StrongInit#${randomUUID().slice(0, 8)}`;
    const nextPassword = `StrongReset#${randomUUID().slice(0, 8)}`;

    // 1. REGISTRATION_INVITE_CODE check against real Postgres
    vi.stubEnv('REGISTRATION_INVITE_CODE', 'PG-INVITE-8A2');
    expect((await app.inject('/api/auth/session')).json().registrationInviteRequired).toBe(true);

    const blockedNoInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {email, displayName: 'Minh Khôi', password: initialPassword},
    });
    expect(blockedNoInvite.statusCode).toBe(403);
    expect(blockedNoInvite.json().error).toBe('invalid_invite_code');

    // Weak password rejected before DB write even with valid inviteCode
    const weakReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {email, displayName: 'Minh Khôi', password: 'password123', inviteCode: 'PG-INVITE-8A2'},
    });
    expect(weakReg.statusCode).toBe(400);
    expect(weakReg.json().error).toBe('weak_password');

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: {origin},
      payload: {email, displayName: 'Minh Khôi', password: initialPassword, inviteCode: 'PG-INVITE-8A2'},
    });
    expect(reg.statusCode, reg.body).toBe(201);
    const userId = reg.json().user.id as string;
    const cookie = String(reg.headers['set-cookie']).split(';')[0];
    const scope: Scope = {origin, cookie, 'x-swmusic-account': userId};

    // 2. Generate 8 SHA-256 recovery codes in app.account_recovery_codes
    const regen = await app.inject({
      method: 'POST',
      url: '/api/auth/recovery-codes/regenerate',
      headers: scope,
      payload: {currentPassword: initialPassword},
    });
    expect(regen.statusCode, regen.body).toBe(200);
    const codes = regen.json().recoveryCodes as string[];
    expect(codes).toHaveLength(8);

    const {rows: dbCodeRows} = await client.query<{code_hash: string; used_at: Date | null}>(
      'SELECT code_hash, used_at FROM app.account_recovery_codes WHERE user_id = $1',
      [userId],
    );
    expect(dbCodeRows).toHaveLength(8);
    expect(dbCodeRows.every((r) => /^[a-f0-9]{64}$/.test(r.code_hash) && r.used_at === null)).toBe(true);

    // 3. Reset password via recovery code -> bumps credential_version = 2, deletes sessions AND pending password_resets, marks used_at
    await client.query(
      `INSERT INTO app.account_password_resets (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + INTERVAL '30 minutes')`,
      ['c'.repeat(64), userId],
    );
    const confirmReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {email, recoveryCode: codes[0], newPassword: nextPassword},
    });
    expect(confirmReset.statusCode, confirmReset.body).toBe(200);

    const {rows: pendingAfterCodeReset} = await client.query(
      'SELECT token_hash FROM app.account_password_resets WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    expect(pendingAfterCodeReset).toHaveLength(0);

    const {rows: [updatedUser]} = await client.query<{credential_version: number}>(
      'SELECT credential_version FROM app.account_users WHERE id = $1',
      [userId],
    );
    expect(updatedUser.credential_version).toBe(2);

    const {rows: remainingSessions} = await client.query(
      'SELECT token_hash FROM app.account_sessions WHERE user_id = $1',
      [userId],
    );
    expect(remainingSessions).toHaveLength(0);
    expect((await app.inject({url: '/api/auth/session', headers: {cookie}})).json().user).toBeNull();

    // Re-using consumed recovery code fails on real Postgres
    const replayReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {email, recoveryCode: codes[0], newPassword: `Another#${randomUUID().slice(0, 8)}`},
    });
    expect(replayReset.statusCode).toBe(400);
    expect(replayReset.json().error).toBe('invalid_recovery_code');

    // 4. Expired password reset token pruning on app.account_password_resets
    await client.query(
      `INSERT INTO app.account_password_resets (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() - INTERVAL '5 minutes'), ($3, $2, now() + INTERVAL '25 minutes')`,
      ['e'.repeat(64), userId, 'f'.repeat(64)],
    );
    const prunedResets = await pruneExpiredPasswordResets((sql, params) => client.query(sql, params), 10);
    expect(prunedResets).toBe(1);
    const {rows: activeResets} = await client.query(
      'SELECT token_hash FROM app.account_password_resets WHERE user_id = $1',
      [userId],
    );
    expect(activeResets).toEqual([{token_hash: 'f'.repeat(64)}]);

    // 5. REQUIRE_EMAIL_VERIFICATION blocks unverified login until email_verified_at is populated
    vi.stubEnv('REQUIRE_EMAIL_VERIFICATION', 'true');
    const blockedUnverified = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email, password: nextPassword},
    });
    expect(blockedUnverified.statusCode).toBe(403);
    expect(blockedUnverified.json().error).toBe('email_verification_required');

    await client.query('UPDATE app.account_users SET email_verified_at = now() WHERE id = $1', [userId]);
    const okVerified = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {origin},
      payload: {email, password: nextPassword},
    });
    expect(okVerified.statusCode, okVerified.body).toBe(200);

    // 6. POST /api/auth/password also purges pending app.account_password_resets rows for that user
    const verifiedCookie = String(okVerified.headers['set-cookie']).split(';')[0];
    const pwChangeRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: {origin, cookie: verifiedCookie, 'x-swmusic-account': userId},
      payload: {currentPassword: nextPassword, newPassword: `ChangedStrong#${randomUUID().slice(0, 8)}`},
    });
    expect(pwChangeRes.statusCode, pwChangeRes.body).toBe(204);
    const {rows: pendingAfterPwChange} = await client.query(
      'SELECT token_hash FROM app.account_password_resets WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    expect(pendingAfterPwChange).toHaveLength(0);

    // 7. POST /api/auth/password-reset/confirm (consumed_token branch) consumes token AND purges other pending resets
    const rawResetToken = randomBytes(24).toString('base64url');
    const resetTokenHash = createHash('sha256').update(rawResetToken).digest('hex');
    await client.query(
      `INSERT INTO app.account_password_resets (token_hash, user_id, expires_at)
       VALUES ($1, $3, now() + INTERVAL '30 minutes'), ($2, $3, now() + INTERVAL '30 minutes')`,
      [resetTokenHash, 'd'.repeat(64), userId],
    );
    const tokenConfirmRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: {origin},
      payload: {token: rawResetToken, newPassword: `TokenResetStrong#${randomUUID().slice(0, 8)}`},
    });
    expect(tokenConfirmRes.statusCode, tokenConfirmRes.body).toBe(200);
    const {rows: pendingAfterTokenReset} = await client.query(
      'SELECT token_hash FROM app.account_password_resets WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    expect(pendingAfterTokenReset).toHaveLength(0);
  });

  it('Batch 8D: persists YouTube Data API v3 search cache in PostgreSQL with RLS, reuses L2 cache across fresh app instances, and prunes expired/overflow rows', async () => {
    vi.stubEnv('YOUTUBE_DATA_API_KEY', 'pg-integration-yt-key');
    vi.stubEnv('YOUTUBE_REGION_CODE', 'VN');
    vi.stubEnv('YT_SEARCH_CACHE_TTL_HOURS', '168');

    // Verify RLS & PUBLIC privilege revocation on app.youtube_search_cache
    const {rows: [rlsMeta]} = await client.query<{
      rowsecurity: boolean;
      public_select: boolean;
    }>(`
      SELECT t.rowsecurity,
             has_table_privilege('public', 'app.youtube_search_cache', 'SELECT') AS public_select
        FROM pg_tables t
       WHERE t.schemaname = 'app'
         AND t.tablename = 'youtube_search_cache'
    `);
    expect(rlsMeta).toEqual({rowsecurity: true, public_select: false});

    let upstreamCalls = 0;
    const writerApp = createApp(
      {
        ping: async () => {},
        query: (sql, params) => client.query(sql, params),
        insert: async () => 0,
      },
      (async (input: string | URL | Request) => {
        const url = String(input);
        expect(url).toContain('googleapis.com/youtube/v3/search');
        expect(url).toContain('type=video');
        expect(url).not.toContain('type=playlist');
        upstreamCalls += 1;
        return new Response(
          JSON.stringify({
            items: [
              {
                id: {videoId: 'Zzn9-ATB9aU'},
                snippet: {
                  title: 'Nàng Thơ',
                  channelTitle: 'Hoàng Dũng - Topic',
                  description: 'Provided to YouTube by Universal Music',
                },
              },
            ],
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }) as typeof fetch,
    );

    const readerApp = createApp(
      {
        ping: async () => {},
        query: (sql, params) => client.query(sql, params),
        insert: async () => 0,
      },
      (async () => {
        throw new Error('L2 PostgreSQL cache hit must not invoke upstream fetcher');
      }) as unknown as typeof fetch,
    );

    try {
      const writeRes = await writerApp.inject({
        method: 'GET',
        url: '/api/youtube/search?q=N%C3%A0ng%20Th%C6%A1',
      });
      expect(writeRes.statusCode).toBe(200);
      expect(upstreamCalls).toBe(1);
      const writtenBody = writeRes.json();
      expect(writtenBody.providerStatus).toBe('ready');
      expect(writtenBody.items).toHaveLength(1);
      expect(writtenBody.items[0].youtube_id).toBe('Zzn9-ATB9aU');
      expect(writtenBody.items[0].streamable).toBe(false);
      expect(writtenBody.items[0].analytics_allowed).toBe(false);

      // Fresh app instance (empty L1 RAM cache) hits L2 Postgres cache & increments hit_count
      const readRes = await readerApp.inject({
        method: 'GET',
        url: '/api/youtube/search?q=%20n%C3%A0ng%20%20th%C6%A1%20',
      });
      expect(readRes.statusCode).toBe(200);
      expect(readRes.json().items[0].youtube_id).toBe('Zzn9-ATB9aU');
      expect(readRes.json().items[0].streamable).toBe(false);
      expect(readRes.json().items[0].analytics_allowed).toBe(false);

      const {rows: [cacheRow]} = await client.query<{hit_count: number}>(
        'SELECT hit_count FROM app.youtube_search_cache WHERE cache_key = $1',
        ['v1:VN:nàng thơ'],
      );
      expect(cacheRow?.hit_count).toBe(1);

      // Insert 1 expired row + 2 extra active rows, then prune with maxRows = 2
      await client.query(
        `INSERT INTO app.youtube_search_cache
           (cache_key, normalized_query, region_code, items_json, albums_json, last_accessed_at, expires_at)
         VALUES
           ('v1:VN:expired-q', 'expired-q', 'VN', '[]'::jsonb, '[]'::jsonb, now() - INTERVAL '2 days', now() - INTERVAL '1 minute'),
           ('v1:VN:old-lru-q', 'old-lru-q', 'VN', '[]'::jsonb, '[]'::jsonb, now() - INTERVAL '1 day', now() + INTERVAL '2 days'),
           ('v1:VN:fresh-lru-q', 'fresh-lru-q', 'VN', '[]'::jsonb, '[]'::jsonb, now() + INTERVAL '1 minute', now() + INTERVAL '2 days')`,
      );

      const pruned = await pruneYoutubeSearchCache(
        (sql, params) => client.query(sql, params),
        {batchLimit: 50, maxRows: 2},
      );
      expect(pruned.expiredDeleted).toBeGreaterThanOrEqual(1);
      expect(pruned.overflowDeleted).toBeGreaterThanOrEqual(1);

      const {rows: remaining} = await client.query<{cache_key: string}>(
        'SELECT cache_key FROM app.youtube_search_cache ORDER BY last_accessed_at DESC',
      );
      expect(remaining).toHaveLength(2);
      expect(remaining.map((r) => r.cache_key)).toContain('v1:VN:fresh-lru-q');
      expect(remaining.map((r) => r.cache_key)).toContain('v1:VN:nàng thơ');
    } finally {
      await writerApp.close();
      await readerApp.close();
    }
  });
});
