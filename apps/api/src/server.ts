import pg from 'pg';
import { createApp, type StampedEvent } from './app.js';
import type { ListeningEvent } from '@swmusic/contracts';
import {assertProductionConfig, registerProductionTransport} from './runtimeConfig.js';
const production = process.env.NODE_ENV === 'production';
if (production) assertProductionConfig();
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL??'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',connectionTimeoutMillis:3000,max:5});
const app=createApp({
  async ping() {
    const {rows: [status]} = await pool.query<{ready: boolean}>(`
      SELECT to_regclass('app.account_users') IS NOT NULL
        AND to_regclass('app.account_telemetry_consent') IS NOT NULL
        AND to_regclass('app.playable_tracks') IS NOT NULL
        AND to_regclass('telemetry.events') IS NOT NULL
        AND to_regclass('dw.fact_playback') IS NOT NULL
        AND to_regclass('dw.v_lb_w1_cohort_retention') IS NOT NULL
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
    const client=await pool.connect();let inserted=0;
    try {await client.query('begin');for(const event of events){
      const result=await client.query('insert into telemetry.events(event_id,play_id,tab_id,sequence_no,occurred_at,body) values($1,$2,$3,$4,$5,$6::jsonb) on conflict(event_id) do nothing',[event.event_id,event.play_id,event.tab_id,event.sequence_no,event.occurred_at,JSON.stringify(event)]);
      inserted+=result.rowCount??0;
    }await client.query('commit');return inserted;
    }catch(error){await client.query('rollback');throw error;}finally{client.release();}
  }
});
if (production) registerProductionTransport(app);
app.addHook('onClose',async()=>{await pool.end();});
const shutdown=()=>{void app.close();};
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
await app.listen({host:process.env.API_HOST??'127.0.0.1',port:Number(process.env.API_PORT??3001)});
console.log('SW Music API listening on local configured host/port');
