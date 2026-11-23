import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {eventSchema, type EventType, type ListeningEvent} from '@swmusic/contracts';
import config from '../data/synthetic/scenario-v2.json';

export const syntheticConfig = config;

export function syntheticUuid(...parts: Array<string | number>): string {
  const bytes = createHash('sha256').update(JSON.stringify(parts)).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type Outcome = 'cancelled_before_start' | 'start_error' | 'early_skip' | 'completed' | 'playback_error' | 'partial_play';
type Event = ListeningEvent & {synthetic_run_id: string; synthetic_dataset_id: string; generator_version: string};

export function buildSyntheticPlayback(datasetId: string, seed: number, users: number, random: () => number) {
  const conf = {...config, seed, users};
  const runId = syntheticUuid(datasetId, JSON.stringify(conf));
  const events: Event[] = [];
  const eventsHash = createHash('sha256');
  const outcomes: Record<Outcome, number> = {cancelled_before_start: 0, start_error: 0, early_skip: 0, completed: 0, playback_error: 0, partial_play: 0};
  const contexts = ['home_shelf', 'album_detail', 'playlist', 'search_results'] as const;
  // Keep the synthetic-v2 population stable when the live catalog gains a provider.
  const syntheticProviders = ['audius', 'jamendo', 'local'] as const;
  const attemptCount = users * conf.playbacksPerUser;
  const origin = Date.parse(conf.observationStart);
  const durationMs = 190_000;
  const windowMs = conf.observationDays * 86_400_000;
  let duplicates = 0;

  for (let index = 0; index < attemptCount; index++) {
    const uid = index % users;
    const playId = syntheticUuid(runId, 'play', index);
    const user = syntheticUuid(runId, 'user', uid);
    const tab = syntheticUuid(runId, 'tab', index);
    const provider = syntheticProviders[Math.floor(random() * syntheticProviders.length)];
    const track = index % 100;
    const providerTrackId = provider === 'local' ? syntheticUuid(runId, 'track', track)
      : provider === 'jamendo' ? String(9_000_000 + track) : `synthetic-track-${track}`;
    const arm = uid % 2 === 0 ? 'control' : 'treatment';
    const tag = random() < 0.5 ? 'x' : 'y';
    const start = origin + Math.floor(random() * (windowMs - durationMs - 20_000));
    let sequence = 0;
    const append = (eventType: EventType, offsetMs: number, payload: Record<string, unknown>) => {
      sequence++;
      const envelope = eventSchema.parse({
        event_id: syntheticUuid(playId, sequence), play_id: playId, tab_id: tab, anonymous_id: user, user_id: null,
        event_type: eventType, schema_version: '0.1', provider, provider_track_id: providerTrackId,
        sequence_no: sequence, client_monotonic_ms: offsetMs, occurred_at: new Date(start + offsetMs).toISOString(),
        data_origin: 'synthetic', user_group: 'external', environment: 'dev', is_synthetic: true, payload
      });
      const event = {...envelope, generator_version: conf.generatorVersion, synthetic_run_id: runId, synthetic_dataset_id: datasetId};
      events.push(event);
      eventsHash.update(JSON.stringify(event)).update('\n');
    };
    const progress = (ms: number) => ({position_ms: ms, cumulative_playing_ms: ms});
    append('play_requested', 0, {
      context_type: contexts[Math.floor(random() * contexts.length)],
      context_id: `synthetic:${runId}:${arm}:${tag}`, track_duration_ms: durationMs
    });

    const startOutcome = random();
    if (startOutcome < conf.cancelRate) {
      append('play_ended', 100, {...progress(0), reason: 'track_switched'});
      outcomes.cancelled_before_start++;
      continue;
    }
    if (startOutcome < conf.cancelRate + conf.startErrorRate) {
      append('playback_error', 3000, {...progress(0), error_code: 'network'});
      outcomes.start_error++;
      continue;
    }

    const normal = Math.sqrt(-2 * Math.log(Math.max(random(), 1e-9))) * Math.cos(2 * Math.PI * random());
    const baselineTtfa = Math.min(4000, Math.max(100, Math.round(conf.baseTtfaMedianMs * Math.exp(conf.baseTtfaLogScale * normal))));
    const ttfa = baselineTtfa + (provider === 'jamendo' ? conf.jamendoTtfaShiftMs : provider === 'local' ? conf.localTtfaShiftMs : 0);
    append('play_started', ttfa, progress(0));
    const completion = conf.controlCompletionRate + (arm === 'treatment' ? conf.treatmentCompletionUplift : 0);
    const skip = conf.baseEarlySkipRate + conf.earlySkipProbabilityPerSecondTtfa * ttfa / 1000;
    const terminalDraw = random();
    if (terminalDraw < completion) {
      append('play_heartbeat', ttfa + 20_000, {...progress(20_000), player_state: 'playing'});
      append('play_ended', ttfa + durationMs, {...progress(durationMs), reason: 'natural_end'});
      outcomes.completed++;
    } else if (terminalDraw < completion + skip) {
      const skipMs = 2000 + Math.floor(random() * 10_000);
      append('play_ended', ttfa + skipMs, {...progress(skipMs), reason: 'user_next'});
      outcomes.early_skip++;
    } else if (terminalDraw < completion + skip + conf.playbackErrorRate) {
      append('playback_error', ttfa + 11_000, {...progress(11_000), error_code: 'network'});
      outcomes.playback_error++;
    } else {
      append('play_ended', ttfa + 60_000, {...progress(60_000), reason: 'stopped'});
      outcomes.partial_play++;
    }
  }

  const originalEventCount = events.length;
  for (let index = 0; index < originalEventCount; index++) {
    if (random() >= conf.duplicateEventShare) continue;
    const duplicate = events[index];
    events.push(duplicate);
    eventsHash.update(JSON.stringify(duplicate)).update('\n');
    duplicates++;
  }
  const groundTruth = {
    treatment_completion_uplift: conf.treatmentCompletionUplift,
    jamendo_ttfa_shift_ms: conf.jamendoTtfaShiftMs,
    early_skip_probability_per_second_ttfa: conf.earlySkipProbabilityPerSecondTtfa,
    negative_controls: {local_ttfa_shift_ms: conf.localTtfaShiftMs, random_tag_effect: conf.independentRandomTagEffect},
    w1_return_probabilities: conf.w1ReturnProbabilities,
    realized_outcomes: outcomes,
    attempts: attemptCount,
    events: events.length,
    duplicate_events: duplicates
  };
  return {runId, conf, events, outputSha256: eventsHash.digest('hex'), groundTruth};
}

export async function reduceSyntheticPlayback(datasetId: string, playback: ReturnType<typeof buildSyntheticPlayback>, listensSha: string) {
  const {runId, conf, events, outputSha256, groundTruth} = playback;
  const digest = createHash('sha256').update(listensSha).update('\0').update(outputSha256).digest('hex');
  const reduceSql = await readFile('data/sql/reduce_fact_playback.sql', 'utf8');
  const pool = new pg.Pool({connectionString: process.env.DATABASE_URL ?? 'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'});
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(383512711, 1)');
      await client.query(`
        DELETE FROM dw.fact_playback f
        USING telemetry.events e
        WHERE f.play_id = e.play_id AND f.data_origin = 'synthetic'
          AND e.body->>'synthetic_dataset_id' = $1`, [datasetId]);
      await client.query("DELETE FROM telemetry.events WHERE body->>'data_origin' = 'synthetic' AND body->>'synthetic_dataset_id' = $1", [datasetId]);
      let storedEvents = 0;
      for (let index = 0; index < events.length; index += 1000) {
        const result = await client.query(`
          INSERT INTO telemetry.events (event_id, play_id, tab_id, sequence_no, occurred_at, body)
          SELECT (e->>'event_id')::uuid, (e->>'play_id')::uuid, (e->>'tab_id')::uuid,
            (e->>'sequence_no')::int, (e->>'occurred_at')::timestamptz, e
          FROM jsonb_array_elements($1::jsonb) AS t(e)
          ON CONFLICT (event_id) DO NOTHING`, [JSON.stringify(events.slice(index, index + 1000))]);
        storedEvents += result.rowCount ?? 0;
      }
      await client.query(reduceSql);
      const counts = await client.query<{outcome_status: Outcome; n: number}>(`
        SELECT outcome_status, COUNT(*)::int AS n
        FROM dw.fact_playback
        WHERE data_origin = 'synthetic' AND context_id LIKE $1
        GROUP BY outcome_status`, [`synthetic:${runId}:%`]);
      const observed = new Map(counts.rows.map((row) => [row.outcome_status, row.n]));
      const outcomesMatch = Object.entries(groundTruth.realized_outcomes)
        .every(([outcome, n]) => (observed.get(outcome as Outcome) ?? 0) === n);
      if (!outcomesMatch || storedEvents !== events.length - groundTruth.duplicate_events) {
        throw new Error('Synthetic reducer outcome or duplicate counts differ from ground truth.');
      }
      const observedDq = {stored_events: storedEvents, duplicate_events: events.length - storedEvents,
        outcomes: Object.fromEntries(observed), outcomes_match: outcomesMatch};
      await client.query('UPDATE dw.synthetic_run_manifests SET is_active = false WHERE dataset_id = $1 AND is_active', [datasetId]);
      await client.query(`
        INSERT INTO dw.synthetic_run_manifests
          (run_id, dataset_id, generator_version, config, output_sha256, ground_truth, observed_dq)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (run_id) DO UPDATE SET
          output_sha256 = EXCLUDED.output_sha256, ground_truth = EXCLUDED.ground_truth,
          observed_dq = EXCLUDED.observed_dq, is_active = true`,
        [runId, datasetId, conf.generatorVersion, conf, digest, groundTruth, observedDq]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
  console.log(`Reduced ${groundTruth.attempts} synthetic plays. Ground-truth outcomes and ${groundTruth.duplicate_events} duplicates reconciled.`);
  console.log(`Run: ${runId} | SHA-256: ${digest}`);
}
