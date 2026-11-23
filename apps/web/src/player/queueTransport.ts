import {currentIndex, type PlaybackQueue, type QueueEntry} from './playbackQueue';

export type RepeatMode = 'off' | 'all' | 'one';
export type TransportQueue = PlaybackQueue & {shuffleOrder?: readonly string[]};

export function setQueueShuffle(queue: TransportQueue, enabled: boolean, random = Math.random): TransportQueue {
  if (enabled === (queue.shuffleOrder !== undefined)) return queue;

  const upcomingStart = currentIndex(queue) + 1;
  const upcoming = queue.entries.slice(upcomingStart);
  const automatic = upcoming.filter((entry) => !entry.manual);
  let shuffleOrder: readonly string[] | undefined;

  if (enabled) {
    shuffleOrder = automatic.map(({id}) => id);
    for (let index = automatic.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [automatic[index], automatic[other]] = [automatic[other], automatic[index]];
    }
  } else {
    const originalPositions = new Map(queue.shuffleOrder?.map((id, index) => [id, index]));
    const appendedPosition = originalPositions.size;
    automatic.sort((a, b) => (originalPositions.get(a.id) ?? appendedPosition)
      - (originalPositions.get(b.id) ?? appendedPosition));
  }

  let automaticIndex = 0;
  const entries = [...queue.entries.slice(0, upcomingStart), ...upcoming.map((entry) => (
    entry.manual ? entry : automatic[automaticIndex++]
  ))];
  return {...queue, entries, shuffleOrder};
}

export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  if (mode === 'off') return 'all';
  return mode === 'all' ? 'one' : 'off';
}

export function nextQueueEntry(queue: PlaybackQueue, mode: RepeatMode, naturalEnd = false): QueueEntry | undefined {
  const index = currentIndex(queue);
  if (naturalEnd && mode === 'one' && index >= 0) return queue.entries[index];
  return queue.entries[index + 1] ?? (mode === 'all' ? queue.entries[0] : undefined);
}

export function previousQueueEntry(queue: PlaybackQueue, mode: RepeatMode): QueueEntry | undefined {
  const index = currentIndex(queue);
  if (index < 0) return undefined;
  return queue.entries[index - 1] ?? (mode === 'all' ? queue.entries.at(-1) : undefined);
}
