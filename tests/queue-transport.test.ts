import {expect, it} from 'vitest';
import {appendQueue, currentIndex, editUpcoming, selectQueue, upcomingEntries, type QueueTrack} from '../apps/web/src/player/playbackQueue';
import {
  nextQueueEntry, nextRepeatMode, previousQueueEntry, setQueueShuffle,
} from '../apps/web/src/player/queueTransport';

const context = {context_type: 'list', context_id: 'local_library'} as const;
const track = (id: string): QueueTrack => ({
  id, title: id, artist: 'Artist', artwork_url: null, streamable: true, duration_ms: 1_000, source_url: '',
});

it('shuffles only upcoming automatic entries and restores by entry ID without losing manual additions', () => {
  const [previous, active, first, second, third, manual] = ['previous', 'active', 'first', 'second', 'third', 'manual'].map(track);
  const original = selectQueue({entries: []}, active, context, [previous, active, first, second, third]);
  const queue = appendQueue(original, manual, context);
  const shuffled = setQueueShuffle(queue, true, () => 0);

  expect(shuffled.currentId).toBe(queue.currentId);
  expect(shuffled.entries.slice(0, 2)).toEqual(queue.entries.slice(0, 2));
  expect(upcomingEntries(shuffled).map(({track}) => track.id)).toEqual(['manual', 'second', 'third', 'first']);
  expect(setQueueShuffle(shuffled, true)).toBe(shuffled);

  const removedId = shuffled.entries.find((entry) => entry.track.id === 'third')!.id;
  const edited = appendQueue(editUpcoming(shuffled, removedId), active, context);
  const restored = setQueueShuffle({...shuffled, ...edited}, false);
  expect(restored.shuffleOrder).toBeUndefined();
  expect(upcomingEntries(restored).map(({track}) => track.id)).toEqual(['manual', 'active', 'first', 'second']);
});

it('keeps the current position when shuffle is disabled partway through a queue', () => {
  const tracks = ['active', 'first', 'second', 'third'].map(track);
  const original = selectQueue({entries: []}, tracks[0], context, tracks);
  const shuffled = setQueueShuffle(original, true, () => 0);
  const advanced = {...shuffled, currentId: shuffled.entries[1].id};
  const restored = setQueueShuffle(advanced, false);

  expect(currentIndex(restored)).toBe(1);
  expect(restored.currentId).toBe(advanced.currentId);
  expect(restored.entries.map(({track}) => track.id)).toEqual(['active', 'second', 'first', 'third']);
});

it('supports off, repeat all and repeat one without using radio entries beyond the queue', () => {
  const [first, last] = ['first', 'last'].map(track);
  const queue = selectQueue({entries: []}, last, context, [first, last]);
  const firstSelected = {...queue, currentId: queue.entries[0].id};

  expect(nextRepeatMode('off')).toBe('all');
  expect(nextRepeatMode('all')).toBe('one');
  expect(nextRepeatMode('one')).toBe('off');
  expect(nextQueueEntry(queue, 'off', true)).toBeUndefined();
  expect(nextQueueEntry(queue, 'all', true)?.track).toEqual(first);
  expect(nextQueueEntry(queue, 'one', true)?.track).toEqual(last);
  expect(nextQueueEntry(queue, 'one')).toBeUndefined();
  expect(nextQueueEntry(firstSelected, 'one')?.track).toEqual(last);
  expect(previousQueueEntry(firstSelected, 'all')?.track).toEqual(last);
  expect(previousQueueEntry(firstSelected, 'one')).toBeUndefined();
  expect(previousQueueEntry({entries: queue.entries}, 'all')).toBeUndefined();
});
