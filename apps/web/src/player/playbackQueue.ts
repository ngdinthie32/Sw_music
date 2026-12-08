import type {PlaybackContext, Track} from '@swmusic/contracts';
import {safeRandomUuid} from '../utils/randomUuid';
import type {LocalTrack} from './localLibrary';
import {isInAppTrack, youtubeTrackLink, OFFICIAL_YOUTUBE_ID_MAP, resolveOfficialYouTubeId} from './trackSources';

export type QueueTrack = Track & Partial<Pick<LocalTrack, 'localFile' | 'lyricLines' | 'analyticsTrackId'>>;
export type QueueEntry = {id: string; track: QueueTrack; context: PlaybackContext; manual: boolean; fromCollection?: boolean};
export type PlaybackQueue = {entries: QueueEntry[]; currentId?: string; shuffleOrder?: readonly string[]};

export const LEGACY_YOUTUBE_ID_MAP = OFFICIAL_YOUTUBE_ID_MAP;

export function sanitizeTrack<T extends Track | QueueTrack>(track: T): T {
  if (track.provider !== 'youtube') return track;
  const rawId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  const youtubeId = resolveOfficialYouTubeId(rawId) || track.youtube_id;
  return {
    ...track,
    youtube_id: youtubeId,
    source_url: youtubeTrackLink({ ...track, youtube_id: youtubeId }),
    stream_url: undefined,
    streamable: false,
    analytics_allowed: false,
    artwork_url: youtubeId && youtubeId !== track.youtube_id ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : track.artwork_url
  };
}

export function currentIndex(queue: PlaybackQueue) {
  return queue.entries.findIndex((entry) => entry.id === queue.currentId);
}

export function upcomingEntries(queue: PlaybackQueue) {
  return queue.entries.slice(currentIndex(queue) + 1);
}

export function selectQueue(queue: PlaybackQueue, track: QueueTrack, context: PlaybackContext, source: QueueTrack[]): PlaybackQueue {
  if (!isInAppTrack(track)) return queue;
  const cleanTrack = track;
  const tracks = source.filter(isInAppTrack);
  let index = tracks.findIndex((candidate) => candidate.id === cleanTrack.id);
  if (context.rank != null && tracks[context.rank - 1]?.id === cleanTrack.id) index = context.rank - 1;
  if (index < 0) {
    index = 0;
    tracks.unshift(cleanTrack);
  }
  const entries = tracks.map((candidate, rank): QueueEntry => ({
    id: safeRandomUuid(),
    track: rank === index ? cleanTrack : candidate,
    context: rank === index ? context : {...context, rank: Math.min(rank + 1, 1000)},
    manual: false
  }));
  const currentId = entries[index].id;
  entries.splice(index + 1, 0, ...upcomingEntries(queue).filter((entry) => entry.manual));
  if (queue.shuffleOrder !== undefined) {
    const automatic = entries.slice(index + 1).filter((entry) => !entry.manual);
    const shuffleOrder = automatic.map(({id}) => id);
    for (let i = automatic.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [automatic[i], automatic[j]] = [automatic[j], automatic[i]];
    }
    let autoIdx = 0;
    for (let i = index + 1; i < entries.length; i++) {
      if (!entries[i].manual) entries[i] = automatic[autoIdx++];
    }
    return {entries, currentId, shuffleOrder};
  }
  return {entries, currentId};
}

export function appendQueue(queue: PlaybackQueue, track: QueueTrack, context: PlaybackContext): PlaybackQueue {
  const entries = [...queue.entries];
  let index = currentIndex(queue) + 1;
  while (entries[index]?.manual) index++;
  entries.splice(index, 0, {id: safeRandomUuid(), track, context, manual: true});
  return {...queue, entries};
}

export function insertNextQueue(queue: PlaybackQueue, track: QueueTrack, context: PlaybackContext): PlaybackQueue {
  const entries = [...queue.entries];
  const insertIndex = Math.max(0, currentIndex(queue) + 1);
  entries.splice(insertIndex, 0, {id: safeRandomUuid(), track, context, manual: true});
  return {...queue, entries};
}

export function appendToEndQueue(queue: PlaybackQueue, track: QueueTrack, context: PlaybackContext, manual = true): PlaybackQueue {
  const entries = [...queue.entries, {id: safeRandomUuid(), track, context, manual}];
  return {...queue, entries};
}

export function editUpcoming(queue: PlaybackQueue, id: string, direction?: -1 | 1): PlaybackQueue {
  const entries = [...queue.entries];
  const index = entries.findIndex((entry) => entry.id === id);
  const boundary = currentIndex(queue) + 1;
  if (index < boundary) return queue;
  if (direction === undefined) entries.splice(index, 1);
  else {
    const destination = index + direction;
    if (destination < boundary || destination >= entries.length) return queue;
    [entries[index], entries[destination]] = [entries[destination], entries[index]];
  }
  return {...queue, entries};
}

export function deleteFromQueue(queue: PlaybackQueue, trackId: string): PlaybackQueue {
  const current = queue.entries[currentIndex(queue)];
  const entries = (current?.track.id === trackId ? upcomingEntries(queue) : queue.entries)
    .filter((entry) => entry.track.id !== trackId);
  const currentId = current?.track.id === trackId ? undefined : queue.currentId;
  if (queue.shuffleOrder !== undefined) {
    const remainingIds = new Set(entries.map((entry) => entry.id));
    return {entries, currentId, shuffleOrder: queue.shuffleOrder.filter((id) => remainingIds.has(id))};
  }
  return {entries, currentId};
}
