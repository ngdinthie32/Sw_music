import pg from 'pg';
import { createApp, type StampedEvent } from './app.js';
import { pruneExpiredPasswordResets, pruneExpiredSessions } from './accounts.js';
import { pruneYoutubeSearchCache } from './youtubeSearchCache.js';
import type { ListeningEvent } from '@swmusic/contracts';
import {assertProductionConfig, registerProductionTransport} from './runtimeConfig.js';
const production = process.env.NODE_ENV === 'production';
if (production) assertProductionConfig();
const rawPoolMax = Number.parseInt(process.env.PG_POOL_MAX ?? '', 10);
const pgPoolMax = Number.isFinite(rawPoolMax) ? Math.min(50, Math.max(5, rawPoolMax)) : 10;
const pool=new pg.Pool({
  connectionString:process.env.DATABASE_URL??'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',
  connectionTimeoutMillis:3000,
  statement_timeout:10_000,
  max:pgPoolMax,
});
const app=createApp({
  async ping() {
    const {rows: [status]} = await pool.query<{ready: boolean}>(`
      SELECT to_regclass('app.account_users') IS NOT NULL
        AND to_regclass('app.account_recovery_codes') IS NOT NULL
        AND to_regclass('app.account_password_resets') IS NOT NULL
        AND to_regclass('app.account_playlists') IS NOT NULL
        AND to_regclass('app.account_playlist_items') IS NOT NULL
        AND to_regclass('app.account_telemetry_consent') IS NOT NULL
        AND to_regclass('app.youtube_search_cache') IS NOT NULL
        AND to_regclass('app.playable_tracks') IS NOT NULL
        AND to_regclass('telemetry.events') IS NOT NULL
        AND to_regclass('dw.fact_playback') IS NOT NULL
        AND to_regclass('dw.v_lb_w1_cohort_retention') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_attribute
          WHERE attrelid = to_regclass('app.account_users') AND attname = 'email_verified_at'
            AND attnum > 0 AND NOT attisdropped
        )
        AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_attribute
          WHERE attrelid = to_regclass('app.track_sources') AND attname = 'catalog_genre'
            AND attnum > 0 AND NOT attisdropped
        ) AS ready
    `);
    if (!status?.ready) return 'schema_incomplete';
  },
  async query(sql: string, params?: any[]) { return pool.query(sql, params); },
  async insert(events: (ListeningEvent | StampedEvent)[]){
    if (!events.length) return 0;
    const client=await pool.connect();
    try {
      await client.query('begin');
      const result=await client.query(
        `INSERT INTO telemetry.events (event_id, play_id, tab_id, sequence_no, occurred_at, body)
         SELECT
           (item->>'event_id')::uuid,
           (item->>'play_id')::uuid,
           (item->>'tab_id')::uuid,
           (item->>'sequence_no')::integer,
           (item->>'occurred_at')::timestamptz,
           item
         FROM jsonb_array_elements($1::jsonb) AS item
         ON CONFLICT (event_id) DO NOTHING`,
        [JSON.stringify(events)]
      );
      await client.query('commit');
      return result.rowCount ?? 0;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }
});
if (production) registerProductionTransport(app);
const SESSION_PRUNE_INTERVAL_MS = 15 * 60 * 1000;
const sessionPruneTimer = setInterval(() => {
  const runQuery = (sql: string, params?: unknown[]) => pool.query(sql, params as any[]);
  void pruneExpiredSessions(runQuery).catch(() => {});
  void pruneExpiredPasswordResets(runQuery).catch(() => {});
  void pruneYoutubeSearchCache(runQuery).catch(() => {});
}, SESSION_PRUNE_INTERVAL_MS);
sessionPruneTimer.unref();
app.addHook('onClose',async()=>{
  clearInterval(sessionPruneTimer);
  await pool.end();
});
const shutdown=()=>{void app.close();};
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
await app.listen({host:process.env.API_HOST??'127.0.0.1',port:Number(process.env.API_PORT??3001)});
console.log('SW Music API listening on local configured host/port');
