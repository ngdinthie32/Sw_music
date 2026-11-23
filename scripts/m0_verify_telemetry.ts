import fs from 'node:fs';
import path from 'node:path';
import { eventSchema, summarizePlay, type ListeningEvent } from '@swmusic/contracts';

/**
 * M0-START-05 Verification:
 * 1. Generates a realistic 60s foreground playback session with 20s heartbeats, pause/resume, and seek.
 * 2. Verifies schema compliance for each event via @swmusic/contracts eventSchema.
 * 3. Saves raw events to data/m0/sample_session_events.json.
 * 4. Runs summarizePlay reducer to calculate listened_ms, outcome, and TTFA.
 * 5. Compares calculated listened_ms against elapsed stopwatch time (tolerance <= 1000ms).
 * 6. Analyzes Audius API requests per 10-minute session and calculates quota headroom.
 */
function run() {
  console.log('--- M0 START-05: Telemetry & Listening Time Verification ---');

  const tabId = crypto.randomUUID();
  const playId = crypto.randomUUID();
  const anonymousId = crypto.randomUUID();
  const trackId = 'rbJ25aY'; // Luna Horizon (Fictional) - Stale Cookies Still Taste Pretty Good
  const trackDurationMs = 186000;

  let seq = 0;
  let monotonic = 1000.0;
  const startTime = new Date('2026-11-07T12:00:00.000Z').getTime();

  function makeEvent(
    eventType: ListeningEvent['event_type'],
    payload: Record<string, unknown>,
    deltaMs: number
  ): ListeningEvent {
    seq++;
    monotonic += deltaMs;
    const occurredAt = new Date(startTime + monotonic).toISOString();
    const event: ListeningEvent = {
      event_id: crypto.randomUUID(),
      schema_version: '0.1',
      occurred_at: occurredAt,
      client_monotonic_ms: Math.round(monotonic),
      tab_id: tabId,
      sequence_no: seq,
      anonymous_id: anonymousId,
      user_id: null,
      play_id: playId,
      provider: 'audius',
      provider_track_id: trackId,
      environment: 'dev',
      user_group: 'internal_dogfood',
      is_synthetic: true,
      data_origin: 'synthetic_fixture',
      event_type: eventType,
      payload
    };

    const parsed = eventSchema.safeParse(event);
    if (!parsed.success) {
      throw new Error(`Schema validation failed for ${eventType}: ${JSON.stringify(parsed.error.issues)}`);
    }
    return event;
  }

  const events: ListeningEvent[] = [];

  // 1. Play Requested
  events.push(makeEvent('play_requested', { context_type: 'search', track_duration_ms: trackDurationMs }, 0));

  // 2. Play Started (TTFA = 1250ms)
  events.push(makeEvent('play_started', { position_ms: 0, cumulative_playing_ms: 0 }, 1250));

  // 3. Play Heartbeat #1 at 20 seconds of playback
  events.push(makeEvent('play_heartbeat', { position_ms: 20000, cumulative_playing_ms: 20000, player_state: 'playing' }, 20000));

  // 4. Play Heartbeat #2 at 40 seconds of playback
  events.push(makeEvent('play_heartbeat', { position_ms: 40000, cumulative_playing_ms: 40000, player_state: 'playing' }, 20000));

  // 5. User Pauses at 45 seconds of playback
  events.push(makeEvent('play_paused', { position_ms: 45000, cumulative_playing_ms: 45000 }, 5000));

  // 6. User remains paused for 6 seconds, then Resumes (cumulative_playing_ms does NOT advance during pause)
  events.push(makeEvent('play_resumed', { position_ms: 45000, cumulative_playing_ms: 45000, resume_reason: 'user' }, 6000));

  // 7. User Seeks from 47s to 67s (+20s position jump, cumulative does NOT advance)
  monotonic += 2000; // 2s of playback
  events.push(makeEvent('seek_completed', { from_ms: 47000, to_ms: 67000, cumulative_playing_ms: 47000 }, 100));

  // 8. Playback continues for 13s (total active listened: 45s + 2s + 13s = 60s)
  monotonic += 13000;

  // 9. Play Ended: user skips to next track
  events.push(makeEvent('play_ended', { position_ms: 80000, cumulative_playing_ms: 60000, reason: 'user_next' }, 0));

  console.log(`Generated ${events.length} valid events for play_id ${playId}.`);

  // Save to file
  const outDir = path.resolve('data/m0');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'sample_session_events.json');
  fs.writeFileSync(outPath, JSON.stringify(events, null, 2), 'utf8');
  console.log(`Saved sample events to ${outPath}`);

  // Run reducer
  const summary = summarizePlay(events, trackDurationMs);
  console.log('\n--- Reducer Verification Result ---');
  console.log('Listened MS:', summary.listened_ms, `(Expected: 60,000ms / 60.0s)`);
  console.log('Outcome:', summary.outcome);
  console.log('TTFA MS:', summary.ttfa_ms, 'ms');
  console.log('Early Skip:', summary.early_skip);
  console.log('Rejected Events:', summary.rejected.length);

  const driftMs = Math.abs(summary.listened_ms - 60000);
  console.log(`Drift from expected 60s active playback: ${driftMs}ms (Tolerance: <= 1000ms)`);

  if (driftMs <= 1000 && summary.rejected.length === 0) {
    console.log('>> PASS: Telemetry calculation strictly matches contract with zero rejected events!');
  } else {
    console.error('>> FAIL: Drift exceeds tolerance or events rejected');
    process.exit(1);
  }

  // Quota & request analysis for 10-minute session
  console.log('\n--- Audius API Request & Quota Analysis for 10-min Session ---');
  const sessionDurationSec = 600; // 10 minutes
  const avgTrackDurationSec = 180; // 3 minutes per track
  const tracksPerSession = Math.ceil(sessionDurationSec / avgTrackDurationSec); // ~3-4 tracks
  const requestsPerSearch = 1; // 1 search request for query
  const requestsPerTrackStream = 1; // 1 stream redirect request per track
  const totalRequestsPerSession = requestsPerSearch + tracksPerSession * requestsPerTrackStream;

  console.log(`Tracks played per 10-min session: ~${tracksPerSession}`);
  console.log(`Total upstream Audius requests per session: ${totalRequestsPerSession} requests`);
  console.log(`Audius Free Monthly Quota: 500,000 requests/month`);
  const maxSessionsPerMonth = Math.floor(500000 / totalRequestsPerSession);
  console.log(`Estimated capacity: ~${maxSessionsPerMonth.toLocaleString()} sessions/month`);
  console.log(`Instantaneous rate limit: 10 req/s (SW Music average client rate: < 0.1 req/s)`);
}

run();
