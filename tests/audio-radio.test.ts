import {describe, expect, it} from 'vitest';
import {audioRadioContext, audioRadioPool, extendAudioRadioQueue, licensedAudioContext,
  startAudioRadioQueue} from '../apps/web/src/player/audioRadio';
import type {LocalTrack} from '../apps/web/src/player/localLibrary';
import {currentIndex, type PlaybackQueue} from '../apps/web/src/player/playbackQueue';

function importedTrack(id: string): LocalTrack {
  return {
    id, title: id, artist: 'Nhạc trên máy', duration_ms: 180000, artwork_url: null, source_url: '',
    streamable: true, localFile: new File(['audio'], id + '.mp3', {type: 'audio/mpeg'}), addedAt: 0,
  };
}

describe('native audio radio', () => {
  it('includes licensed local assets when the library is empty and uses valid imports when present', () => {
    const fallback = audioRadioPool();
    expect(fallback).toHaveLength(12);
    for (const track of fallback) {
      expect(track).toMatchObject({provider: 'incompetech', streamable: true, license_type: 'CC BY 4.0', analytics_allowed: false});
      expect(track.stream_url).toMatch(/^\/music\/incompetech\/[A-Z0-9]+\.mp3$/);
    }

    const imported = importedTrack('local:audio');
    const external = {...importedTrack('external'), provider: 'youtube' as const};
    expect(audioRadioPool([imported, external, imported])).toEqual([imported]);
  });

  it('starts with a different track and keeps manual entries ahead of the shuffled suggestions', () => {
    const pool = audioRadioPool();
    const [first, second, third] = pool;
    const manual = {id: 'manual', track: third, context: audioRadioContext, manual: true};
    const previous: PlaybackQueue = {
      currentId: 'old',
      entries: [{id: 'old', track: first, context: audioRadioContext, manual: false}, manual],
    };
    const queue = startAudioRadioQueue(previous, pool, first.id, () => 0.999);
    expect(queue.entries[currentIndex(queue)].track).toBe(second);
    expect(queue.entries[1]).toBe(manual);
    expect(new Set(queue.entries.map(({track}) => track.id)).size).toBe(queue.entries.length);
    expect(startAudioRadioQueue(previous, pool, undefined, () => 0).entries[0].track).toBe(second);
  });

  it('preserves manual queue order and adds tracks behind it as the queue runs low', () => {
    const [first, second, third] = audioRadioPool();
    const queue: PlaybackQueue = {
      currentId: 'active',
      entries: [
        {id: 'active', track: first, context: audioRadioContext, manual: false},
        {id: 'manual1', track: second, context: audioRadioContext, manual: true},
        {id: 'manual2', track: third, context: audioRadioContext, manual: true},
      ],
    };
    const replenished = extendAudioRadioQueue(queue, audioRadioPool());
    expect(replenished.currentId).toBe('active');
    expect(replenished.entries.slice(0, 3)).toEqual(queue.entries);
    expect(replenished.entries.slice(3)).toHaveLength(4);
    expect(replenished.entries.slice(3).every(({manual}) => !manual)).toBe(true);
    expect(extendAudioRadioQueue(replenished, audioRadioPool())).toBe(replenished);
  });

  it('can continue beyond one pass through the catalog and bounds history without adjacent repeats', () => {
    const pool = audioRadioPool();
    const initial = startAudioRadioQueue({entries: []}, pool, undefined, () => 0);
    const heard = [initial.entries[0].track.id];
    let queue = initial;
    for (let count = 1; count < 75; count++) {
      const next = queue.entries[currentIndex(queue) + 1];
      expect(next).toBeDefined();
      expect(next.track.id).not.toBe(heard.at(-1));
      heard.push(next.track.id);
      queue = extendAudioRadioQueue({...queue, currentId: next.id}, pool);
      expect(currentIndex(queue)).toBeLessThanOrEqual(10);
      expect(queue.entries.length).toBeLessThanOrEqual(17);
    }
    expect(new Set(heard).size).toBe(pool.length);
    expect(new Set(heard.slice(0, pool.length)).size).toBe(pool.length);
  });

  it('retains the source context when continuing from the licensed shelf', () => {
    const pool = audioRadioPool();
    const queue = extendAudioRadioQueue({entries: []}, pool, licensedAudioContext);
    expect(queue.entries.length).toBeGreaterThan(0);
    expect(queue.entries.every(({context}) => context === licensedAudioContext)).toBe(true);
  });

  it('keeps radio available after a manual queue outlasts the retained history', () => {
    const pool = audioRadioPool();
    const manual = Array.from({length: 16}, (_, index) => ({
      id: `manual:${index}`, track: importedTrack(`local:manual:${index}`),
      context: {context_type: 'queue'} as const, manual: true,
    }));
    let queue = startAudioRadioQueue({entries: manual}, pool, undefined, () => 0);
    const initialEntry = queue.entries[0];
    expect(queue.entries.slice(1, 1 + manual.length)).toEqual(manual);

    for (const entry of manual) {
      queue = extendAudioRadioQueue({...queue, currentId: entry.id}, pool, audioRadioContext);
    }

    expect(queue.entries).not.toContain(initialEntry);
    const next = queue.entries[currentIndex(queue) + 1];
    expect(next).toMatchObject({manual: false, context: audioRadioContext, track: {provider: 'incompetech'}});
  });
});
