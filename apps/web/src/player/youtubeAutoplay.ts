import { resolveOfficialYouTubeId, youtubeVideoIdPattern } from '@swmusic/contracts';
import type { YouTubeSelection, YouTubeVideo } from './trackSources';

export const TARGET_UPCOMING = 50;
export const MAX_HISTORY = 20;
export const MAX_SEEN_HISTORY = 120;
export const COLLECTION_AUTOPLAY_THRESHOLD = 7;

const maxBatchSize = 12;

const RELATED_ARTIST_CLUSTERS: Record<string, readonly string[]> = {
  'hoàng dũng': ['vũ.', 'phan mạnh quỳnh', 'vũ cát tường', 'đức phúc', 'chillies', 'thịnh suy'],
  'vũ.': ['hoàng dũng', 'chillies', 'thịnh suy', 'đen', 'da lab'],
  'sơn tùng m-tp': ['wren evans', 'hieuthuhai', 'mono', 'tăng duy tân', 'grey d'],
  'wren evans': ['sơn tùng m-tp', 'hieuthuhai', 'mono', 'grey d', 'phùng khánh linh'],
  'hieuthuhai': ['wren evans', 'sơn tùng m-tp', 'mono', 'lyly', 'grey d'],
  'đen': ['vũ.', 'chillies', 'thịnh suy', 'da lab', 'hoàng dũng'],
  'chillies': ['vũ.', 'đen', 'grey d', 'thịnh suy', 'da lab', 'hoàng dũng'],
  'phùng khánh linh': ['wren evans', 'grey d', 'vũ.', 'hoàng dũng'],
  'taylor swift': ['sabrina carpenter', 'billie eilish', 'lady gaga', 'charlie puth'],
  'sabrina carpenter': ['taylor swift', 'billie eilish', 'dua lipa'],
  'billie eilish': ['taylor swift', 'sabrina carpenter', 'lady gaga', 'the weeknd'],
  'lady gaga': ['bruno mars', 'taylor swift', 'billie eilish'],
  'bruno mars': ['lady gaga', 'rosé', 'the weeknd', 'charlie puth', 'ed sheeran'],
  'the weeknd': ['doja cat', 'bruno mars', 'billie eilish'],
  'doja cat': ['the weeknd', 'dua lipa', 'sabrina carpenter'],
  'dua lipa': ['doja cat', 'alan walker', 'avicii', 'the chainsmokers'],
  'newjeans': ['blackpink', 'le sserafim', 'aespa', 'bts', 'jung kook'],
  'blackpink': ['newjeans', 'rosé', 'bts', 'jung kook', 'le sserafim'],
  'bts': ['jung kook', 'blackpink', 'newjeans', 'le sserafim'],
  'jung kook': ['bts', 'blackpink', 'rosé', 'bruno mars', 'newjeans'],
  'rosé': ['blackpink', 'bruno mars', 'jung kook', 'newjeans'],
  'le sserafim': ['newjeans', 'aespa', 'blackpink', 'bts'],
  'aespa': ['le sserafim', 'newjeans', 'blackpink', 'bts'],
};

function primaryArtistKey(artist?: string): string {
  if (!artist) return '';
  return artist.split(/\s*(?:ft\.?|feat\.?|x|&|,)\s*/i)[0].trim().toLowerCase();
}

export interface SlidingWindowResult {
  queue: YouTubeVideo[];
  currentSlot: number;
  seenHistory: string[];
  addedCount: number;
  deferAutoplayActive?: boolean;
}

/**
 * Push one or more IDs into chronological seenHistory without duplicates at tail,
 * bounded to MAX_SEEN_HISTORY (120) most recent entries.
 */
export function appendSeenHistory(existingHistory: readonly string[], newIds: readonly string[], maxLen = MAX_SEEN_HISTORY): string[] {
  const next = existingHistory.map((id) => resolveOfficialYouTubeId(id)).filter((id) => youtubeVideoIdPattern.test(id));
  const indexMap = new Map<string, number>();
  const deduped: string[] = [];
  for (const id of next) {
    if (!indexMap.has(id)) {
      indexMap.set(id, deduped.length);
      deduped.push(id);
    }
  }
  for (const rawId of newIds) {
    const id = resolveOfficialYouTubeId(rawId);
    if (!youtubeVideoIdPattern.test(id)) continue;
    const prevIdx = indexMap.get(id);
    if (prevIdx !== undefined) {
      deduped.splice(prevIdx, 1);
      // Rebuild indexMap positions cleanly after removal
      indexMap.clear();
      deduped.forEach((item, idx) => indexMap.set(item, idx));
    }
    indexMap.set(id, deduped.length);
    deduped.push(id);
  }
  return deduped.length > maxLen ? deduped.slice(deduped.length - maxLen) : deduped;
}

/**
 * Spotify-style Sliding Window queue maintainer:
 * - Trims played history behind MAX_HISTORY (20), moving trimmed IDs into seenHistory (max 120).
 * - Maintains TARGET_UPCOMING (50) upcoming tracks ahead of currentSlot when continuous is active.
 * - Never duplicates currently playing track, any existing upcoming track, or unavailableIds.
 * - Tier 1 (Fresh): excludes all IDs in seenHistory.
 * - Tier 2 (LRU Fallback): only when real valid pool < 100 tracks and Tier 1 is exhausted, pulls oldest IDs from seenHistory.
 * - Diversity: avoids placing two consecutive tracks by the same primary artist; gently prefers same/related artists to the current track.
 */
export function fillSlidingWindowQueue(
  currentQueue: readonly YouTubeVideo[],
  currentSlot: number,
  pool: readonly YouTubeVideo[],
  seenHistory: readonly string[],
  unavailableIds: ReadonlySet<string>,
  targetUpcoming = TARGET_UPCOMING,
  options?: { continuous?: boolean; maxHistory?: number; maxSeenHistory?: number; repeat?: 'off' | 'all' | 'one' }
): SlidingWindowResult {
  const continuous = options?.continuous ?? true;
  const repeat = options?.repeat ?? 'off';
  const lockQueue = repeat === 'all' || repeat === 'one';
  const maxHistory = options?.maxHistory ?? MAX_HISTORY;
  const maxSeen = options?.maxSeenHistory ?? MAX_SEEN_HISTORY;

  let workingQueue = currentQueue.slice();
  let workingSlot = Math.max(0, Math.min(currentSlot, Math.max(0, workingQueue.length - 1)));
  let workingSeen = appendSeenHistory(seenHistory, [], maxSeen);

  // Trim played history behind currentSlot > maxHistory (paused when repeat locks the queue)
  if (!lockQueue && workingSlot > maxHistory) {
    const trimCount = workingSlot - maxHistory;
    const trimmed = workingQueue.slice(0, trimCount);
    workingSeen = appendSeenHistory(workingSeen, trimmed.map((v) => v.id), maxSeen);
    workingQueue = workingQueue.slice(trimCount);
    workingSlot = maxHistory;
  }

  // Drop any known unavailable tracks from upcoming slots (unless queue is locked by repeat)
  if (!lockQueue && unavailableIds.size > 0 && workingQueue.length > workingSlot + 1) {
    workingQueue = workingQueue.filter((v, idx) => {
      if (idx <= workingSlot) return true;
      const normId = resolveOfficialYouTubeId(v.id);
      return !unavailableIds.has(v.id) && !unavailableIds.has(normId);
    });
  }

  // Deduplicate eligible pool by resolved YouTube ID
  const validPoolMap = new Map<string, YouTubeVideo>();
  for (const item of pool) {
    const normId = resolveOfficialYouTubeId(item.id);
    if (!youtubeVideoIdPattern.test(normId)) continue;
    if (unavailableIds.has(item.id) || unavailableIds.has(normId)) continue;
    if (!validPoolMap.has(normId)) {
      validPoolMap.set(normId, item);
    }
  }
  const validPool = [...validPoolMap.values()];
  const validPoolSize = validPool.length;

  const remaining = workingQueue.length > 0 ? Math.max(0, workingQueue.length - 1 - workingSlot) : 0;
  const effectiveTarget = validPoolSize > 0
    ? Math.min(Math.max(0, targetUpcoming), Math.max(0, validPoolSize - 1))
    : 0;

  if (!continuous || lockQueue || remaining >= effectiveTarget) {
    return {
      queue: workingQueue,
      currentSlot: workingSlot,
      seenHistory: workingSeen,
      addedCount: 0,
    };
  }

  // Active IDs in current + upcoming must never be duplicated in upcoming
  const activeIds = new Set<string>();
  for (let i = workingSlot; i < workingQueue.length; i++) {
    const v = workingQueue[i];
    if (v) {
      activeIds.add(v.id);
      activeIds.add(resolveOfficialYouTubeId(v.id));
    }
  }

  const seenRankMap = new Map<string, number>();
  workingSeen.forEach((id, idx) => {
    seenRankMap.set(id, idx);
    seenRankMap.set(resolveOfficialYouTubeId(id), idx);
  });

  const currentTrack = workingQueue[workingSlot];
  const currentArtist = primaryArtistKey(currentTrack?.artist);
  const relatedArtists = currentArtist ? (RELATED_ARTIST_CLUSTERS[currentArtist] ?? []) : [];

  const isEligible = (song: YouTubeVideo) => {
    const normId = resolveOfficialYouTubeId(song.id);
    return !activeIds.has(song.id) && !activeIds.has(normId);
  };

  // Tier 1 (Fresh): not in seenHistory and not currently playing/upcoming
  const tier1Raw = validPool.filter((song) => {
    if (!isEligible(song)) return false;
    const normId = resolveOfficialYouTubeId(song.id);
    return !seenRankMap.has(song.id) && !seenRankMap.has(normId);
  });

  // Shuffle Tier 1 then sort gently by related-artist affinity
  const tier1 = [...tier1Raw];
  for (let i = tier1.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tier1[i], tier1[j]] = [tier1[j], tier1[i]];
  }
  if (currentArtist) {
    tier1.sort((a, b) => {
      const artA = primaryArtistKey(a.artist);
      const artB = primaryArtistKey(b.artist);
      const scoreA = artA === currentArtist ? 2 : relatedArtists.includes(artA) ? 1 : 0;
      const scoreB = artB === currentArtist ? 2 : relatedArtists.includes(artB) ? 1 : 0;
      return scoreB - scoreA;
    });
  }

  // Tier 2 (LRU Fallback): ONLY when validPoolSize < 100 and Tier 1 is insufficient, ordered oldest-seen first
  const tier2: YouTubeVideo[] = [];
  if (validPoolSize < 100) {
    const seenCandidates = validPool.filter((song) => {
      if (!isEligible(song)) return false;
      const normId = resolveOfficialYouTubeId(song.id);
      return seenRankMap.has(song.id) || seenRankMap.has(normId);
    });
    seenCandidates.sort((a, b) => {
      const rankA = seenRankMap.get(resolveOfficialYouTubeId(a.id)) ?? seenRankMap.get(a.id) ?? 0;
      const rankB = seenRankMap.get(resolveOfficialYouTubeId(b.id)) ?? seenRankMap.get(b.id) ?? 0;
      return rankA - rankB;
    });
    tier2.push(...seenCandidates);
  }

  const candidatePool = [...tier1, ...tier2];
  const needed = effectiveTarget - remaining;
  const appended: YouTubeVideo[] = [];
  let lastArtist = primaryArtistKey(workingQueue[workingQueue.length - 1]?.artist);

  for (let count = 0; count < needed && candidatePool.length > 0; count++) {
    // Diversity: find first candidate with a different primary artist than lastArtist
    let pickIdx = candidatePool.findIndex((song) => {
      const art = primaryArtistKey(song.artist);
      return !lastArtist || !art || art !== lastArtist;
    });
    if (pickIdx < 0) {
      pickIdx = 0;
    }
    const [picked] = candidatePool.splice(pickIdx, 1);
    const pickedNormId = resolveOfficialYouTubeId(picked.id);
    activeIds.add(picked.id);
    activeIds.add(pickedNormId);
    appended.push({ ...picked, manual: false, fromCollection: false });
    lastArtist = primaryArtistKey(picked.artist);
  }

  return {
    queue: appended.length > 0 ? [...workingQueue, ...appended] : workingQueue,
    currentSlot: workingSlot,
    seenHistory: workingSeen,
    addedCount: appended.length,
  };
}

function toCleanYouTubeVideo(video: YouTubeVideo, manual = false): YouTubeVideo {
  const id = resolveOfficialYouTubeId(video.id);
  return {
    id,
    title: video.title,
    ...(video.artist !== undefined ? { artist: video.artist } : {}),
    ...(video.customTitle !== undefined ? { customTitle: video.customTitle } : {}),
    ...(video.artwork_url !== undefined ? { artwork_url: video.artwork_url } : {}),
    ...(video.duration_ms !== undefined ? { duration_ms: video.duration_ms } : {}),
    manual,
    ...(video.fromCollection !== undefined ? { fromCollection: video.fromCollection } : {}),
  };
}

export interface TransitionYouTubeQueueParams {
  currentQueue: readonly YouTubeVideo[];
  currentSlot: number;
  hasActiveSession: boolean;
  selection: YouTubeSelection;
  pool: readonly YouTubeVideo[];
  seenHistory: readonly string[];
  unavailableIds: ReadonlySet<string>;
  continuous: boolean;
  repeat?: 'off' | 'all' | 'one';
  targetUpcoming?: number;
  maxHistory?: number;
  maxSeenHistory?: number;
  deferAutoplay?: boolean;
  collectionIds?: readonly string[];
}

/**
 * Transitions the SW Music YouTube queue when the user selects track B while playing track A:
 * - Pushes previous active track A into persistent seenHistory.
 * - Excludes both A and B (and unavailableIds) from upcoming so A never drops into "Phát tiếp theo".
 * - replaceQueue = false: replaces only active track with B, keeps existing upcoming (both manual & auto), refills via fillSlidingWindowQueue.
 * - replaceQueue = true: keeps all manual: true pinned tracks right after B, replaces automatic upcoming with new collection, refills if continuous.
 * - deferAutoplay = true: delays fillSlidingWindowQueue while remaining non-manual collection tracks exceed COLLECTION_AUTOPLAY_THRESHOLD (7) and repeat === 'off'; once remainingCollectionCount <= 7, flushes all collectionIds into seenHistory and fills remaining slots up to 50 with fromCollection: false.
 */
export function transitionYouTubeQueue({
  currentQueue,
  currentSlot,
  hasActiveSession,
  selection,
  pool,
  seenHistory,
  unavailableIds,
  continuous,
  repeat = 'off',
  targetUpcoming = TARGET_UPCOMING,
  maxHistory = MAX_HISTORY,
  maxSeenHistory = MAX_SEEN_HISTORY,
  deferAutoplay,
  collectionIds,
}: TransitionYouTubeQueueParams): SlidingWindowResult {
  const effectiveDeferAutoplay = deferAutoplay ?? Boolean(selection.deferAutoplay);
  const rawCollectionIds = collectionIds ?? selection.collectionIds ?? [];
  const cleanBId = resolveOfficialYouTubeId(selection.id);
  const videoB = toCleanYouTubeVideo({
    ...selection,
    id: cleanBId,
    ...(effectiveDeferAutoplay && selection.fromCollection === undefined ? { fromCollection: true } : {}),
  }, false);

  const safeSlot = currentQueue.length > 0
    ? Math.max(0, Math.min(currentSlot, currentQueue.length - 1))
    : 0;
  const prevTrack = hasActiveSession ? currentQueue[safeSlot] : undefined;
  const prevAId = prevTrack?.id ? resolveOfficialYouTubeId(prevTrack.id) : null;

  const workingSeen = prevAId && youtubeVideoIdPattern.test(prevAId)
    ? appendSeenHistory(seenHistory, [prevAId], maxSeenHistory)
    : appendSeenHistory(seenHistory, [], maxSeenHistory);

  const isExcludedFromUpcoming = (v: YouTubeVideo): boolean => {
    const nid = resolveOfficialYouTubeId(v.id);
    if (!youtubeVideoIdPattern.test(nid)) return true;
    if (nid === cleanBId) return true;
    if (prevAId && nid === prevAId) return true;
    return unavailableIds.has(v.id) || unavailableIds.has(nid);
  };

  const existingUpcoming = hasActiveSession ? currentQueue.slice(safeSlot + 1) : [];
  let baseQueue: YouTubeVideo[];

  if (selection.replaceQueue === true) {
    const pinnedManual: YouTubeVideo[] = [];
    const seenUpcoming = new Set<string>([cleanBId]);
    for (const v of existingUpcoming) {
      if (v.manual !== true || isExcludedFromUpcoming(v)) continue;
      const nid = resolveOfficialYouTubeId(v.id);
      if (seenUpcoming.has(nid)) continue;
      seenUpcoming.add(nid);
      pinnedManual.push(toCleanYouTubeVideo(v, true));
    }

    const rawIncoming = selection.queue?.length ? selection.queue : [videoB];
    const startIdx = rawIncoming.findIndex((v) => resolveOfficialYouTubeId(v.id) === cleanBId);
    const tailIncoming = startIdx >= 0 ? rawIncoming.slice(startIdx + 1) : rawIncoming;
    const newAuto: YouTubeVideo[] = [];
    for (const v of tailIncoming) {
      if (isExcludedFromUpcoming(v)) continue;
      const nid = resolveOfficialYouTubeId(v.id);
      if (seenUpcoming.has(nid)) continue;
      seenUpcoming.add(nid);
      const tagged = effectiveDeferAutoplay && v.fromCollection === undefined ? { ...v, fromCollection: true } : v;
      newAuto.push(toCleanYouTubeVideo(tagged, false));
    }

    baseQueue = [videoB, ...pinnedManual, ...newAuto];
  } else if (hasActiveSession) {
    const preservedUpcoming: YouTubeVideo[] = [];
    const seenUpcoming = new Set<string>([cleanBId]);
    for (const v of existingUpcoming) {
      if (isExcludedFromUpcoming(v)) continue;
      const nid = resolveOfficialYouTubeId(v.id);
      if (seenUpcoming.has(nid)) continue;
      seenUpcoming.add(nid);
      preservedUpcoming.push(toCleanYouTubeVideo(v, Boolean(v.manual)));
    }
    baseQueue = [videoB, ...preservedUpcoming];
  } else {
    const rawIncoming = selection.queue?.length ? selection.queue : [videoB];
    const startIdx = rawIncoming.findIndex((v) => resolveOfficialYouTubeId(v.id) === cleanBId);
    const tailIncoming = startIdx >= 0 ? rawIncoming.slice(startIdx + 1) : rawIncoming;
    const initialUpcoming: YouTubeVideo[] = [];
    const seenUpcoming = new Set<string>([cleanBId]);
    for (const v of tailIncoming) {
      if (isExcludedFromUpcoming(v)) continue;
      const nid = resolveOfficialYouTubeId(v.id);
      if (seenUpcoming.has(nid)) continue;
      seenUpcoming.add(nid);
      const isManual = Boolean(v.manual);
      const tagged = effectiveDeferAutoplay && !isManual && v.fromCollection === undefined
        ? { ...v, fromCollection: true }
        : v;
      initialUpcoming.push(toCleanYouTubeVideo(tagged, isManual));
    }
    baseQueue = [videoB, ...initialUpcoming];
  }

  if (effectiveDeferAutoplay) {
    const remainingCollectionCount = baseQueue
      .slice(1)
      .filter((v) => v.fromCollection && !v.manual)
      .length;
    if (repeat !== 'off' || remainingCollectionCount > COLLECTION_AUTOPLAY_THRESHOLD) {
      return {
        queue: baseQueue,
        currentSlot: 0,
        seenHistory: workingSeen,
        addedCount: 0,
        deferAutoplayActive: true,
      };
    }
    const flushedSeen = appendSeenHistory(workingSeen, [...rawCollectionIds, cleanBId], maxSeenHistory);
    const filled = fillSlidingWindowQueue(
      baseQueue,
      0,
      pool,
      flushedSeen,
      unavailableIds,
      targetUpcoming,
      {
        continuous,
        repeat,
        maxHistory,
        maxSeenHistory,
      }
    );
    return {
      ...filled,
      deferAutoplayActive: false,
    };
  }

  const filled = fillSlidingWindowQueue(
    baseQueue,
    0,
    pool,
    workingSeen,
    unavailableIds,
    targetUpcoming,
    {
      continuous,
      repeat,
      maxHistory,
      maxSeenHistory,
    }
  );
  return {
    ...filled,
    deferAutoplayActive: false,
  };
}

/** Selects the next batch using listening history ordered from oldest to newest. */
export function nextYouTubeSongs(
  pool: readonly YouTubeVideo[],
  recentIds: readonly string[],
  unavailableIds: ReadonlySet<string>,
  limit = 6,
): YouTubeVideo[] {
  if (!Number.isSafeInteger(limit) || limit <= 0) return [];

  const eligible = new Map<string, YouTubeVideo>();
  for (const song of pool) {
    if (!youtubeVideoIdPattern.test(song.id) || unavailableIds.has(song.id) || eligible.has(song.id)) continue;
    eligible.set(song.id, song);
  }

  const choices = [...eligible.values()];
  for (let index = choices.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [choices[index], choices[other]] = [choices[other], choices[index]];
  }

  // Pick unheard songs first, then cycle through the least recently heard when needed.
  const lastPlayedAt = new Map(recentIds.map((id, index) => [id, index]));
  choices.sort((a, b) => (lastPlayedAt.get(a.id) ?? -1) - (lastPlayedAt.get(b.id) ?? -1));
  return choices.slice(0, Math.min(limit, maxBatchSize));
}

/**
 * Toggles Fisher-Yates shuffle on non-manual upcoming YouTube tracks after currentSlot,
 * preserving manual pinned positions and storing original automatic IDs for restoration.
 */
export function shuffleYouTubeQueue(
  currentQueue: readonly YouTubeVideo[],
  currentSlot: number,
  enabled: boolean,
  prevShuffleOrder?: readonly string[],
  random = Math.random,
): { queue: YouTubeVideo[]; shuffleOrder: readonly string[] | undefined } {
  if (currentQueue.length === 0) {
    return { queue: [], shuffleOrder: enabled ? [] : undefined };
  }
  const safeSlot = Math.max(0, Math.min(currentSlot, currentQueue.length - 1));
  const upcomingStart = safeSlot + 1;
  const upcoming = currentQueue.slice(upcomingStart);
  const automatic = upcoming.filter((video) => !video.manual);
  let shuffleOrder: readonly string[] | undefined;

  if (enabled) {
    shuffleOrder = automatic.map((video) => video.id);
    for (let index = automatic.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [automatic[index], automatic[other]] = [automatic[other], automatic[index]];
    }
  } else {
    const positionQueues = new Map<string, number[]>();
    (prevShuffleOrder ?? []).forEach((id, index) => {
      const list = positionQueues.get(id);
      if (list) list.push(index);
      else positionQueues.set(id, [index]);
    });
    const fallbackPosition = prevShuffleOrder?.length ?? 0;
    const ranked = automatic.map((video, currentIdx) => {
      const positions = positionQueues.get(video.id);
      const originalPos = positions && positions.length > 0 ? positions.shift()! : fallbackPosition;
      return { video, originalPos, currentIdx };
    });
    ranked.sort((a, b) => (a.originalPos - b.originalPos) || (a.currentIdx - b.currentIdx));
    for (let index = 0; index < ranked.length; index++) {
      automatic[index] = ranked[index].video;
    }
  }

  let autoIndex = 0;
  const nextUpcoming = upcoming.map((video) => (video.manual ? video : automatic[autoIndex++]));
  return {
    queue: [...currentQueue.slice(0, upcomingStart), ...nextUpcoming],
    shuffleOrder,
  };
}
