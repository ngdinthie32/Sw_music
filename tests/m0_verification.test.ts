import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { eventSchema, summarizePlay, type ListeningEvent } from '@swmusic/contracts';

describe('M0 Milestone Verification Suite', () => {
  it('START-01: provider-review.md exists and covers essential legal requirements', () => {
    expect(existsSync('docs/provider-review.md')).toBe(true);
    const content = readFileSync('docs/provider-review.md', 'utf8');
    expect(content).toContain('Audius');
    expect(content).toContain('Attribution');
    expect(content).toContain('Quota');
    expect(content).toContain('Stream-gated');
  });

  it('START-03: tracks_sample.csv has at least 30 streamable verified tracks across genres', () => {
    expect(existsSync('data/m0/tracks_sample.csv')).toBe(true);
    const lines = readFileSync('data/m0/tracks_sample.csv', 'utf8').trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(31); // header + 30 tracks
    const header = lines[0];
    expect(header).toContain('track_id');
    expect(header).toContain('play_success');
    expect(header).toContain('genre');

    // Check that play_success is true for verified tracks
    const rows = lines.slice(1);
    const successful = rows.filter(r => r.includes(',true,'));
    expect(successful.length).toBeGreaterThanOrEqual(30);
  });

  it('START-05: sample session events strictly validate and listened_ms matches stopwatch', () => {
    expect(existsSync('data/m0/sample_session_events.json')).toBe(true);
    const events = JSON.parse(readFileSync('data/m0/sample_session_events.json', 'utf8')) as ListeningEvent[];
    expect(events.length).toBeGreaterThanOrEqual(6);

    // Each event must pass Zod schema
    for (const ev of events) {
      const parsed = eventSchema.safeParse(ev);
      expect(parsed.success).toBe(true);
    }

    // Reducer must compute listened_ms without rejected events
    const summary = summarizePlay(events, 186000);
    expect(summary.rejected).toHaveLength(0);
    expect(summary.listened_ms).toBe(60000); // exactly 60 seconds
    expect(summary.outcome).toBe('stopped_before_complete');
    expect(summary.ttfa_ms).toBe(1250);
  });
});
