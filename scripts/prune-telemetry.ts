import pg from 'pg';

const {DATABASE_URL} = process.env;
if (!DATABASE_URL) throw new Error('Set DATABASE_URL explicitly before running telemetry retention.');
const args = process.argv.slice(2);
if (args.length > 1 || args.length === 1 && args[0] !== '--apply') {
  throw new Error('Usage: npm run data:prune:telemetry -- [--apply]');
}
const apply = args[0] === '--apply';
const pool = new pg.Pool({connectionString: DATABASE_URL, connectionTimeoutMillis: 5000});
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    // Serialize with the playback reducer and account erasure.
    await client.query('SELECT pg_advisory_xact_lock(383512711, 1)');
    if (apply) await client.query('LOCK TABLE telemetry.events IN SHARE ROW EXCLUSIVE MODE');
    const raw = `
      SELECT e.play_id FROM telemetry.events e
      GROUP BY e.play_id
      HAVING MAX(e.received_at) < now() - INTERVAL '60 days'
         AND BOOL_AND(telemetry.playback_event_origin(e.body)
                      NOT IN ('synthetic', 'synthetic_fixture', 'public_dataset'))
         AND EXISTS (
           SELECT 1 FROM dw.fact_playback f
           WHERE f.play_id = e.play_id AND f.last_event_received_at >= MAX(e.received_at)
         )`;
    const facts = `
      SELECT f.play_id FROM dw.fact_playback f
      WHERE f.last_event_received_at < now() - INTERVAL '180 days'
        AND f.data_origin NOT IN ('synthetic', 'synthetic_fixture', 'public_dataset')
        AND (NOT EXISTS (SELECT 1 FROM telemetry.events e WHERE e.play_id = f.play_id)
             OR f.play_id IN (${raw}))`;
    let rawCount = 0;
    if (apply) {
      const deletedRaw = await client.query<{play_id: string}>(
        `DELETE FROM telemetry.events WHERE play_id IN (${raw}) RETURNING play_id`
      );
      rawCount = deletedRaw.rowCount ?? 0;
      const rawPlayIds = Array.from(new Set(deletedRaw.rows.map((r) => r.play_id)));
      if (rawPlayIds.length > 0) {
        await client.query(
          `UPDATE dw.fact_playback
           SET raw_pruned_at = COALESCE(raw_pruned_at, now())
           WHERE play_id = ANY($1::uuid[])`,
          [rawPlayIds]
        );
      }
    } else {
      rawCount = (await client.query(`SELECT COUNT(*)::int AS count FROM telemetry.events WHERE play_id IN (${raw})`)).rows[0].count;
    }

    let factCount = 0;
    if (apply) {
      const deletedFacts = await client.query<{play_id: string}>(
        `DELETE FROM dw.fact_playback WHERE play_id IN (${facts}) RETURNING play_id`
      );
      factCount = deletedFacts.rowCount ?? 0;
      const factPlayIds = Array.from(new Set(deletedFacts.rows.map((r) => r.play_id)));
      if (factPlayIds.length > 0) {
        await client.query('DELETE FROM telemetry.events WHERE play_id = ANY($1::uuid[])', [factPlayIds]);
      }
    } else {
      factCount = (await client.query(`SELECT COUNT(*)::int AS count FROM dw.fact_playback WHERE play_id IN (${facts})`)).rows[0].count;
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({mode: apply ? 'applied' : 'preview', rawEvents: rawCount, factPlays: factCount}));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
