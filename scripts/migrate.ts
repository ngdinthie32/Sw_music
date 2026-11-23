import pg from 'pg';
import {readdir,readFile} from 'node:fs/promises';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL??'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',connectionTimeoutMillis:3000});
const client=await pool.connect();
try {
  await client.query('create table if not exists public.schema_migrations(name text primary key,applied_at timestamptz default now())');
  for(const name of (await readdir('db/migrations')).filter(n=>n.endsWith('.sql')).sort()){
    const exists=await client.query('select 1 from public.schema_migrations where name=$1',[name]);if(exists.rowCount)continue;
    await client.query('begin');try{await client.query(await readFile(`db/migrations/${name}`,'utf8'));await client.query('insert into public.schema_migrations(name) values($1)',[name]);await client.query('commit');console.log(`Applied ${name}`);}catch(error){await client.query('rollback');throw error;}
  }
  await client.query(await readFile('data/sql/plays.sql','utf8'));console.log('Analytics view ready');
  await client.query(await readFile('data/sql/dashboard_kpi_views.sql','utf8'));console.log('Dashboard KPI views ready');
  await client.query(await readFile('data/sql/listenbrainz_cohort_views.sql','utf8'));console.log('ListenBrainz cohort views ready');
} finally{client.release();await pool.end();}
