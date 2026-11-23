// scripts/etl-playback-fact.ts
import pg from 'pg';
import { readFile } from 'node:fs/promises';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',
  connectionTimeoutMillis: 5000
});

async function runETL() {
  const client = await pool.connect();
  console.log('--- SW MUSIC INCREMENTAL ETL FACT_PLAYBACK ---');
  try {
    const wmBefore = await client.query('SELECT last_received_at FROM dw.etl_watermarks WHERE job_name = $1', ['reduce_fact_playback']);
    console.log(`Current Watermark: ${wmBefore.rows[0]?.last_received_at?.toISOString() ?? 'None'}`);

    console.log('Executing reduce_fact_playback.sql...');
    const reduceSql = await readFile('data/sql/reduce_fact_playback.sql', 'utf8');

    await client.query('BEGIN');
    // Coordinate snapshots with app.erase_account_telemetry so an erased play cannot be reinserted.
    await client.query('SELECT pg_advisory_xact_lock(383512711, 1)');
    const result = await client.query(reduceSql);
    await client.query('COMMIT');

    const wmAfter = await client.query('SELECT last_received_at FROM dw.etl_watermarks WHERE job_name = $1', ['reduce_fact_playback']);
    console.log(`Updated Watermark: ${wmAfter.rows[0]?.last_received_at?.toISOString()}`);

    const countRes = await client.query('SELECT count(*) AS total_fact_rows FROM dw.fact_playback');
    console.log(`Total rows in dw.fact_playback: ${countRes.rows[0].total_fact_rows}`);

    // --- 3 SQL DATA QUALITY CHECKS ---
    console.log('\n--- EXECUTING 3 SQL DATA QUALITY CHECKS ---');

    // DQ 1: Idempotency & Unique key check
    const dq1 = await client.query(`
      SELECT play_id, COUNT(*) AS duplicate_count
      FROM dw.fact_playback
      GROUP BY play_id
      HAVING COUNT(*) > 1;
    `);
    console.log(`[DQ 1] Duplicate play_id count: ${dq1.rowCount ?? 0} (Expected: 0) -> ${dq1.rowCount === 0 ? 'PASSED ✅' : 'FAILED ❌'}`);

    // DQ 2: Duration sanity check (listened_ms <= 1.2 * track_duration_ms)
    const dq2 = await client.query(`
      SELECT play_id, listened_ms, track_duration_ms
      FROM dw.fact_playback
      WHERE track_duration_ms > 0 
        AND listened_ms > (track_duration_ms * 1.2);
    `);
    console.log(`[DQ 2] Duration outlier count (>1.2x): ${dq2.rowCount ?? 0} (Expected: 0) -> ${dq2.rowCount === 0 ? 'PASSED ✅' : 'FAILED ❌'}`);

    // DQ 3: Raw plays still available for replay must have a matching fact.
    const dq3 = await client.query(`
      WITH raw_plays AS (
        SELECT DISTINCT play_id
        FROM telemetry.events
      )
      SELECT COUNT(*) AS raw_play_count, COUNT(f.play_id) AS matched_facts,
        COUNT(*) FILTER (WHERE f.play_id IS NULL) AS unmapped_gap
      FROM raw_plays r LEFT JOIN dw.fact_playback f USING (play_id);
    `);
    const gap = Number(dq3.rows[0]?.unmapped_gap ?? 0);
    console.log(`[DQ 3] Raw plays without a fact: ${gap} (Raw: ${dq3.rows[0]?.raw_play_count}, Matched: ${dq3.rows[0]?.matched_facts}) (Expected: 0) -> ${gap === 0 ? 'PASSED ✅' : 'FAILED ❌'}`);

    if (dq1.rowCount || dq2.rowCount || gap) {
      console.error('\nETL committed, but one or more data quality checks failed.');
      process.exitCode = 1;
    } else {
      console.log('\nETL & DQ Pipeline completed successfully.');
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('ETL Pipeline Failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

void runETL();
