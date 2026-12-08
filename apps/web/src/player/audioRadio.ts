import {bundledIncompetechStream, type PlaybackContext, type Track} from '@swmusic/contracts';
import {safeRandomUuid} from '../utils/randomUuid';
import type {LocalTrack} from './localLibrary';
import {currentIndex, selectQueue, type PlaybackQueue, type QueueTrack} from './playbackQueue';

export const audioRadioContext: PlaybackContext = {context_type: 'queue_auto', context_id: 'audio_radio'};
export const licensedAudioContext: PlaybackContext = {context_type: 'home_shelf', context_id: 'licensed_audio'};

const refillThreshold = 2;
const refillSize = 6;
const retainedHistory = 10;

// Bundled recordings are individually reviewed and documented with hashes in the audio credits.
const reviewedRecordings = [
  ['USUAN2500001', 'Cretaceous Dawn', 245064],
  ['USUAN2500002', 'Sauropod Spotting', 225192],
  ['USUAN2300009', 'Galactic Rap', 142028],
  ['USUAN2300003', 'Morning', 153156],
  ['USUAN2500003', 'Dentaneosuchus Hunt', 246504],
  ['USUAN2300004', 'Southern Gothic', 147200],
  ['USUAN2200002', 'Boogie Party', 271752],
  ['USUAN2100030', 'Space Jazz', 369502],
  ['USUAN1900030', 'Study And Relax', 223399],
  ['USUAN1500076', 'Pixelland', 233796],
  ['USUAN1500068', 'The Show Must Be Go', 216059],
  ['USUAN1300012', 'Local Forecast - Elevator', 189205],
] as const;

const bundledTracks = reviewedRecordings.flatMap<QueueTrack>(([isrc, title, duration_ms]) => {
  const stream_url = bundledIncompetechStream(isrc);
  return stream_url ? [{
    id: `incompetech:${isrc}`,
    title,
    artist: 'Kevin MacLeod',
    duration_ms,
    provider: 'incompetech',
    source_url: `https://incompetech.com/music/royalty-free/index.html?isrc=${isrc}`,
    stream_url,
    artwork_url: null,
    streamable: true,
    license_type: 'CC BY 4.0',
    license_url: 'https://creativecommons.org/licenses/by/4.0/',
    attribution_text: `${title} — Kevin MacLeod (incompetech.com), CC BY 4.0`,
    analytics_allowed: false,
  }] : [];
});

export function audioRadioPool(localTracks: readonly LocalTrack[] = []): QueueTrack[] {
  const localAudio = localTracks.filter(({localFile, provider, streamable}) =>
    streamable && (!provider || provider === 'local') && localFile?.size > 0);
  return [...new Map((localAudio.length ? localAudio : bundledTracks).map((track) => [track.id, track])).values()];
}

export function buildComprehensiveRadioPool(
  localTracks: readonly LocalTrack[] = [],
  curatedTracks: readonly (Track | QueueTrack)[] = [],
): QueueTrack[] {
  const localAudio = localTracks.filter(({localFile, provider, streamable}) =>
    streamable && (!provider || provider === 'local') && localFile?.size > 0);

  const combined: QueueTrack[] = [
    ...localAudio,
    ...curatedTracks.map((t) => ({ ...t, streamable: true })),
    ...bundledTracks,
  ];

  return [...new Map(combined.map((track) => [track.id, track])).values()];
}

export function startAudioRadioQueue(
  queue: PlaybackQueue,
  pool: readonly QueueTrack[],
  currentTrackId: string | undefined,
  random = Math.random,
): PlaybackQueue {
  if (!pool.length) return queue;

  const shuffled = [...pool];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  if (shuffled.length > 1 && shuffled[0].id === currentTrackId) {
    [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  }

  const first = shuffled[0];
  return extendAudioRadioQueue(selectQueue(queue, first, audioRadioContext, [first]), shuffled, audioRadioContext);
}

export function extendAudioRadioQueue(
  queue: PlaybackQueue,
  pool: readonly QueueTrack[],
  context?: PlaybackContext,
): PlaybackQueue {
  const index = currentIndex(queue);
  const trim = Math.max(0, index - retainedHistory);
  const upcoming = queue.entries.length - index - 1;
  const entries = trim > 0 ? queue.entries.slice(trim) : queue.entries;
  // A long manual queue can outlive the starting track in retained history.
  const needsContinuation = context && !queue.entries.slice(index + 1)
    .some((entry) => !entry.manual && entry.context.context_id === context.context_id);
  if ((upcoming > refillThreshold && !needsContinuation) || pool.length === 0) {
    return trim > 0 ? {...queue, entries} : queue;
  }

  // Rank tracks by their most recent scheduled position, including the tail of the queue.
  const replenished = [...entries];
  const lastScheduled = new Map(replenished.map(({track}, position) => [track.id, position]));
  for (let remaining = Math.max(1, refillSize - upcoming); remaining > 0; remaining--) {
    const lastId = replenished.at(-1)?.track.id;
    let candidate: QueueTrack | undefined;
    let oldestPosition = Number.POSITIVE_INFINITY;
    for (const track of pool) {
      if (pool.length > 1 && track.id === lastId) continue;
      const position = lastScheduled.get(track.id) ?? -1;
      if (position < oldestPosition) {
        candidate = track;
        oldestPosition = position;
      }
    }
    if (!candidate) break;
    lastScheduled.set(candidate.id, replenished.length);
    replenished.push({id: safeRandomUuid(), track: candidate, context: context ?? audioRadioContext, manual: false});
  }
  return {...queue, entries: replenished};
}
