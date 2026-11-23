import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL??'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',connectionTimeoutMillis:3000});
try {
  const {rows} = await pool.query("select schemaname,tablename,rowsecurity from pg_tables where schemaname in ('app','telemetry','dw') order by schemaname,tablename");
  console.table(rows);
  if (rows.length < 17 || rows.some((row) => !row.rowsecurity)) throw new Error('Missing tables or RLS');
  console.log(`Database schema and RLS verified: ${rows.length} tables have RLS enabled`);
} finally {
  await pool.end();
}
