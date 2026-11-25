import {expect, it} from 'vitest';
import type {Track} from '@swmusic/contracts';
import {appendQueue, appendToEndQueue, currentIndex, deleteFromQueue, editUpcoming, insertNextQueue, selectQueue, upcomingEntries, type PlaybackQueue} from '../apps/web/src/player/playbackQueue';
import {setQueueShuffle} from '../apps/web/src/player/queueTransport';

const track = (id: string): Track => ({id, title: id, artist: 'Artist', artwork_url: null, streamable: true, duration_ms: 1000, source_url: ''});
const library = {context_type: 'list', context_id: 'local_library'} as const;

it('retains the source order and gives manually queued tracks priority without collapsing repeats', () => {
  const first = track('first');
  const second = track('second');
  const planned = selectQueue({entries: []}, first, library, [first, second]);
  const queued = appendQueue(appendQueue(planned, second, library), first, library);
  const upcoming = upcomingEntries(queued);
  expect(upcoming.map((entry) => entry.track.id)).toEqual(['second', 'first', 'second']);
  expect(new Set(upcoming.map((entry) => entry.id)).size).toBe(3);
  expect(upcomingEntries(selectQueue(queued, track('new'), library, [])).map((entry) => entry.track.id)).toEqual(['second', 'first']);
});

it('moves and removes only upcoming entries and keeps pending tracks after deleting the playing file', () => {
  const [previous, current, next, last] = ['previous', 'current', 'next', 'last'].map(track);
  const queue = selectQueue({entries: []}, current, library, [previous, current, next, last]);
  const [firstId, secondId] = upcomingEntries(queue).map((entry) => entry.id);
  expect(currentIndex(queue)).toBe(1);
  expect(editUpcoming(queue, firstId, -1)).toBe(queue);
  expect(editUpcoming(queue, queue.currentId!)).toBe(queue);
  const reordered = editUpcoming(queue, secondId, -1);
  expect(upcomingEntries(reordered).map((entry) => entry.track.id)).toEqual(['last', 'next']);
  const deleted = deleteFromQueue(editUpcoming(reordered, firstId), current.id);
  expect(currentIndex(deleted)).toBe(-1);
  expect(upcomingEntries(deleted).map((entry) => entry.track.id)).toEqual(['last']);
});

it('distinguishes between insertNext (play next) and appendToEnd (add to end)', () => {
  const [a, b, c, nextSong, endSong] = ['a', 'b', 'c', 'nextSong', 'endSong'].map(track);
  const queue = selectQueue({entries: []}, a, library, [a, b, c]);
  // Initially upcoming is [b, c]
  expect(upcomingEntries(queue).map((e) => e.track.id)).toEqual(['b', 'c']);

  // Insert next puts track immediately after 'a'
  const withNext = insertNextQueue(queue, nextSong, library);
  expect(upcomingEntries(withNext).map((e) => e.track.id)).toEqual(['nextSong', 'b', 'c']);

  // Append to end puts track at the very end
  const withBoth = appendToEndQueue(withNext, endSong, library);
  expect(upcomingEntries(withBoth).map((e) => e.track.id)).toEqual(['nextSong', 'b', 'c', 'endSong']);
});

it('preserves active shuffleOrder in selectQueue when switching tracks', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(track);
  const initial = selectQueue({entries: []}, a, library, [a, b, c, d]);
  const shuffledQueue: PlaybackQueue = {
    ...initial,
    shuffleOrder: upcomingEntries(initial).map((entry) => entry.id),
  };

  // Starting from index 0 preserves shuffleOrder for all upcoming automatic tracks and restores order when toggled off
  const selectedFromStart = selectQueue(shuffledQueue, a, library, [a, b, c, d]);
  expect(selectedFromStart.shuffleOrder).toHaveLength(3);
  expect(upcomingEntries(selectedFromStart)).toHaveLength(3);
  const restored = setQueueShuffle(selectedFromStart, false);
  expect(restored.shuffleOrder).toBeUndefined();
  expect(upcomingEntries(restored).map((entry) => entry.track.id)).toEqual(['b', 'c', 'd']);

  // Switching to track 'c' mid-list preserves shuffle state for its upcoming automatic tail ('d')
  const switched = selectQueue(shuffledQueue, c, library, [a, b, c, d]);
  expect(switched.shuffleOrder).toBeDefined();
  expect(switched.shuffleOrder?.length).toBe(upcomingEntries(switched).length);
  expect(switched.entries[currentIndex(switched)]?.track.id).toBe('c');

  const afterDelete = deleteFromQueue(selectedFromStart, 'b');
  expect(afterDelete.shuffleOrder?.every((id) => afterDelete.entries.some((e) => e.id === id))).toBe(true);
});
