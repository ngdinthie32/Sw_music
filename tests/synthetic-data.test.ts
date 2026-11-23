import {describe, expect, it} from 'vitest';
import {eventSchema} from '@swmusic/contracts';
import {buildSyntheticPlayback, syntheticUuid} from '../scripts/synthetic-playback';

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('deterministic raw playback generation', () => {
  it('reproduces the run ID, raw output hash and duplicate count from identical inputs', () => {
    const first = buildSyntheticPlayback('qa_synthetic', 42, 40, seededRandom(42));
    const second = buildSyntheticPlayback('qa_synthetic', 42, 40, seededRandom(42));
    expect(first.runId).toBe(second.runId);
    expect(first.outputSha256).toBe(second.outputSha256);
    expect(first.events).toEqual(second.events);
    expect(first.groundTruth.duplicate_events).toBeGreaterThan(0);
    expect(new Set(first.events.map((event) => event.event_id)).size)
      .toBe(first.events.length - first.groundTruth.duplicate_events);
    expect(Object.values(first.groundTruth.realized_outcomes).reduce((a, b) => a + b, 0)).toBe(160);
  });

  it('keeps each clean event within the public player contract and isolates datasets', () => {
    const first = buildSyntheticPlayback('qa_synthetic', 42, 40, seededRandom(42));
    const second = buildSyntheticPlayback('qa_other', 42, 40, seededRandom(42));
    expect(first.runId).not.toBe(second.runId);
    expect(first.outputSha256).not.toBe(second.outputSha256);
    for (const event of first.events) {
      const {synthetic_run_id, synthetic_dataset_id, generator_version, ...envelope} = event;
      expect(eventSchema.safeParse(envelope).success).toBe(true);
      expect(synthetic_run_id).toBe(first.runId);
      expect(synthetic_dataset_id).toBe('qa_synthetic');
      expect(generator_version).toBe('synthetic-v2');
      expect(event.user_id).toBeNull();
      expect(event.is_synthetic).toBe(true);
    }
    expect(syntheticUuid('same', 1)).toBe(syntheticUuid('same', 1));
  });
});
