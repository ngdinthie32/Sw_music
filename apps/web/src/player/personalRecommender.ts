// apps/web/src/player/personalRecommender.ts
import { isMusicTrackCandidate, type Track } from '@swmusic/contracts';
import type { AccountUser } from '../account/client';
import { ALL_CURATED_SHELVES, ALL_HOT_TRACKS, type CuratedShelfData } from '../data/curatedTracks';
import { albumTracksToAllPlayable, CURATED_ALBUMS } from '../data/curatedAlbums';
import { normalizeMixTrackKeys } from './dailyMixEngine';
import { resolveOfficialYouTubeId } from './trackSources';

export type InteractionType = 'completed' | 'partial' | 'early_skip';

export interface InteractionSignal {
  trackId: string;
  artist: string;
  type: InteractionType;
  timestamp: number;
}

export function getInteractionSignalsKey(userId: string | null | undefined): string {
  return `swmusic.interaction_signals.${userId || 'guest'}`;
}

export function loadInteractionSignals(userId: string | null | undefined): InteractionSignal[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem(getInteractionSignalsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveInteractionSignal(
  userId: string | null | undefined,
  signal: { trackId: string; artist: string; type: InteractionType }
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const key = getInteractionSignalsKey(userId);
    const existing = loadInteractionSignals(userId);
    const updated = [
      { ...signal, timestamp: Date.now() },
      ...existing.filter((s) => s.trackId !== signal.trackId)
    ].slice(0, 100);
    localStorage.setItem(key, JSON.stringify(updated));
  } catch {}
}

export function clearInteractionSignals(userId: string | null | undefined): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(getInteractionSignalsKey(userId));
  } catch {}
}

const ARTIST_CLUSTERS: Record<string, string[]> = {
  'Hoàng Dũng': ['Vũ.', 'Phan Mạnh Quỳnh', 'Vũ Cát Tường', 'Đức Phúc', 'Chillies', 'Thịnh Suy'],
  'Vũ.': ['Hoàng Dũng', 'Chillies', 'Thịnh Suy', 'Đen', 'Da LAB'],
  'Sơn Tùng M-TP': ['Wren Evans', 'HIEUTHUHAI', 'MONO', 'Tăng Duy Tân', 'GREY D'],
  'Wren Evans': ['Sơn Tùng M-TP', 'HIEUTHUHAI', 'MONO', 'GREY D', 'Phùng Khánh Linh'],
  'HIEUTHUHAI': ['Wren Evans', 'Sơn Tùng M-TP', 'MONO', 'LyLy', 'GREY D'],
  'Đen': ['Vũ.', 'Chillies', 'Thịnh Suy', 'Da LAB', 'Hoàng Dũng'],
  'Chillies': ['Vũ.', 'Đen', 'GREY D', 'Thịnh Suy', 'Da LAB', 'Hoàng Dũng'],
  'Da LAB': ['Đen', 'Chillies', 'Thịnh Suy', 'Vũ.'],
  'Phan Mạnh Quỳnh': ['Hoàng Dũng', 'Vũ.', 'Vũ Cát Tường', 'Soobin Hoàng Sơn'],
  'Vũ Cát Tường': ['Hoàng Dũng', 'Phan Mạnh Quỳnh', 'Đức Phúc', 'ERIK'],
  'Đức Phúc': ['ERIK', 'Hoàng Dũng', 'Soobin Hoàng Sơn', 'Vũ Cát Tường'],
  'ERIK': ['Đức Phúc', 'Soobin Hoàng Sơn', 'Hoàng Tôn'],
  'Soobin Hoàng Sơn': ['ERIK', 'Đức Phúc', 'Hoàng Dũng', 'Hoàng Tôn'],
  'Phùng Khánh Linh': ['Wren Evans', 'GREY D', 'Vũ.', 'Hoàng Dũng'],
  'Taylor Swift': ['Sabrina Carpenter', 'Billie Eilish', 'Lady Gaga', 'Charlie Puth'],
  'Sabrina Carpenter': ['Taylor Swift', 'Billie Eilish', 'Dua Lipa'],
  'Billie Eilish': ['Taylor Swift', 'Sabrina Carpenter', 'Lady Gaga', 'The Weeknd'],
  'Lady Gaga': ['Bruno Mars', 'Taylor Swift', 'Billie Eilish'],
  'Bruno Mars': ['Lady Gaga', 'ROSÉ', 'The Weeknd', 'Charlie Puth', 'Ed Sheeran'],
  'The Weeknd': ['Doja Cat', 'Bruno Mars', 'Billie Eilish'],
  'Doja Cat': ['The Weeknd', 'Dua Lipa', 'Sabrina Carpenter'],
  'Dua Lipa': ['Doja Cat', 'Alan Walker', 'Avicii', 'The Chainsmokers'],
  'NewJeans': ['BLACKPINK', 'LE SSERAFIM', 'aespa', 'BTS', 'Jung Kook'],
  'BLACKPINK': ['NewJeans', 'ROSÉ', 'BTS', 'Jung Kook', 'LE SSERAFIM'],
  'BTS': ['Jung Kook', 'BLACKPINK', 'NewJeans', 'LE SSERAFIM'],
  'Jung Kook': ['BTS', 'BLACKPINK', 'ROSÉ', 'Bruno Mars', 'NewJeans'],
  'LE SSERAFIM': ['NewJeans', 'aespa', 'BLACKPINK', 'BTS'],
  'aespa': ['LE SSERAFIM', 'NewJeans', 'BLACKPINK', 'BTS'],
  'IU': ['NewJeans', 'BTS', 'Jung Kook', 'Vũ.']
};

const LOWERCASE_CLUSTERS = new Map<string, string[]>();
for (const [key, cluster] of Object.entries(ARTIST_CLUSTERS)) {
  LOWERCASE_CLUSTERS.set(key.toLowerCase().trim(), cluster.map((a) => a.toLowerCase().trim()));
}

export interface PersonalizedRecommendationResult {
  hasProfile: boolean;
  algorithmVersion: 'v2-time-decay-mmr';
  userGreetingName: string;
  topArtists: string[];
  madeForYouShelf: CuratedShelfData | null;
  artistSpotlightShelf: CuratedShelfData | null;
  recentShelf: CuratedShelfData | null;
}

export function isTestCCBYTrack(track: { provider?: string; artist?: string; id?: string }): boolean {
  if (track.provider === 'incompetech') return true;
  if (track.id?.startsWith('incompetech:')) return true;
  const art = (track.artist || '').toLowerCase();
  return art.includes('kevin macleod');
}

const CURATED_WHITELIST_IDS: ReadonlySet<string> = (() => {
  const ids = new Set<string>();
  const add = (id?: string | null) => {
    if (!id) return;
    ids.add(id);
    const clean = resolveOfficialYouTubeId(id.startsWith('yt-') ? id.slice(3) : id);
    if (clean) {
      ids.add(clean);
      ids.add(`yt-${clean}`);
    }
  };
  for (const t of ALL_HOT_TRACKS) {
    add(t.id);
    add(t.youtube_id);
  }
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const t of shelf.tracks) {
      add(t.id);
      add(t.youtube_id);
    }
  }
  for (const album of CURATED_ALBUMS) {
    for (const t of album.tracks ?? []) {
      add(t.provider_track_id);
    }
  }
  return ids;
})();

const DIRTY_ARTIST_REGEX = /\b(bolero|td\s*acoustic|minh\s*t[uú]|acoustic\s*cover|cover|karaoke|tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|nonstop|mashup|nh[aạ]c\s*v[aà]ng|nh[aạ]c\s*tr[ữ]\s*t[iì]nh|nh[aạ]c\s*ch[ế]|truy[eệ]n|audiobook|podcast|vlog|gaming|beat\s*chu[aâ]n|guitar\s*cover|piano\s*cover)\b|\bacoustic$/i;
const DIRTY_TITLE_REGEX = /tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|\b\d+\s*b[aà]i|top\s*\d+|\bcover\b|guitar\s*cover|piano\s*cover|nh[aạ]c\s*kh[ôo]ng\s*l[ơờ]i|karaoke|beat\s*chu[aâ]n|mashup|nonstop|bolero|speed\s*up|sped\s*up|1\s*hour|1\s*gi[ơờ]/i;

export function isDirtyOrJunkTrack(item: {
  id?: string;
  trackId?: string;
  youtube_id?: string | null;
  provider?: string;
  title?: string;
  artist?: string;
  duration_ms?: number;
}): boolean {
  if (isTestCCBYTrack({ id: item.id ?? item.trackId, provider: item.provider, artist: item.artist })) {
    return true;
  }
  const rawArtist = (item.artist || '').trim();
  const normArtist = rawArtist.toLowerCase();
  if (!rawArtist || normArtist === 'youtube' || normArtist === 'unknown' || normArtist === 'unknown artist' || normArtist === 'nghệ sĩ') {
    return true;
  }
  if (DIRTY_ARTIST_REGEX.test(rawArtist)) {
    return true;
  }
  const isCurated =
    (item.id ? CURATED_WHITELIST_IDS.has(item.id) : false) ||
    (item.trackId ? CURATED_WHITELIST_IDS.has(item.trackId) : false) ||
    (item.youtube_id ? CURATED_WHITELIST_IDS.has(item.youtube_id) : false);
  if (item.title !== undefined) {
    const title = item.title.trim();
    if (!title || DIRTY_TITLE_REGEX.test(title)) {
      return true;
    }
    if (isCurated) {
      return false;
    }
    if (item.duration_ms && (item.duration_ms < 45_000 || item.duration_ms > 720_000)) {
      return true;
    }
    if (!isMusicTrackCandidate({
      title,
      channel: rawArtist,
      durationSec: item.duration_ms ? item.duration_ms / 1000 : 210
    })) {
      return true;
    }
  } else if (isCurated) {
    return false;
  }
  return false;
}

export function cleanArtistName(raw: string): string {
  return raw.split(/\s+(?:ft\.?|x|&)\s+/i)[0].trim();
}

export function normalizeArtist(raw: string): string {
  return cleanArtistName(raw).toLowerCase().trim();
}

export function computePersonalizedRecommendations({
  user,
  favorites = [],
  recentPlayed = [],
  catalog = ALL_CURATED_SHELVES,
  seed = 0,
  excludeTrackIds = [],
  interactionSignals
}: {
  user: AccountUser | null;
  favorites?: Track[];
  recentPlayed?: Track[];
  catalog?: CuratedShelfData[];
  seed?: number;
  excludeTrackIds?: string[];
  interactionSignals?: InteractionSignal[];
}): PersonalizedRecommendationResult {
  if (!user && favorites.length === 0 && recentPlayed.length === 0) {
    return {
      hasProfile: false,
      algorithmVersion: 'v2-time-decay-mmr',
      userGreetingName: '',
      topArtists: [],
      madeForYouShelf: null,
      artistSpotlightShelf: null,
      recentShelf: null
    };
  }

  const isGuest = !user;
  const userGreetingName = isGuest
    ? 'bạn'
    : (user.displayName?.trim() || user.email?.split('@')[0] || 'bạn');

  // Extract artist weights from favorites and recent plays (normalized case-insensitively)
  const artistWeights = new Map<string, number>();
  const originalArtistCasing = new Map<string, string>();
  const dirtyTrackIds = new Set<string>();
  const cleanRecentPlayed: Track[] = [];

  for (const track of favorites) {
    if (isDirtyOrJunkTrack(track)) {
      dirtyTrackIds.add(track.id);
      if (track.youtube_id) dirtyTrackIds.add(track.youtube_id);
      continue;
    }
    const rawArtist = cleanArtistName(track.artist);
    const norm = normalizeArtist(rawArtist);
    if (!originalArtistCasing.has(norm)) originalArtistCasing.set(norm, rawArtist);
    artistWeights.set(norm, (artistWeights.get(norm) ?? 0) + 3.5);
  }

  for (let i = 0; i < recentPlayed.length; i++) {
    const track = recentPlayed[i];
    if (isDirtyOrJunkTrack(track)) {
      dirtyTrackIds.add(track.id);
      if (track.youtube_id) dirtyTrackIds.add(track.youtube_id);
      continue;
    }
    cleanRecentPlayed.push(track);
    const rawArtist = cleanArtistName(track.artist);
    const norm = normalizeArtist(rawArtist);
    if (!originalArtistCasing.has(norm)) originalArtistCasing.set(norm, rawArtist);
    const recencyWeight = 2.0 * Math.pow(0.92, i);
    artistWeights.set(norm, (artistWeights.get(norm) ?? 0) + recencyWeight);
  }

  // Load client interaction signals with exponential time decay: w(Δt) = e^(-ln(2) * Δt / 7) (7-day half-life)
  const signals = interactionSignals ?? loadInteractionSignals(user ? user.id : 'guest');
  const now = Date.now();
  const completedTrackBonus = new Map<string, number>();
  const earlySkipPenalties = new Map<string, number>();

  for (const sig of signals) {
    if (dirtyTrackIds.has(sig.trackId) || isDirtyOrJunkTrack({ trackId: sig.trackId, artist: sig.artist })) continue;
    const normArtist = normalizeArtist(sig.artist);
    if (!originalArtistCasing.has(normArtist)) originalArtistCasing.set(normArtist, cleanArtistName(sig.artist));
    const ageDays = Math.max(0, (now - sig.timestamp) / (1000 * 60 * 60 * 24));
    const decay = Math.exp((-Math.LN2 * ageDays) / 7);

    // Track bonuses/penalties keyed by trackId and YouTube ID if present
    const addScore = (map: Map<string, number>, id: string, amount: number) => {
      map.set(id, (map.get(id) ?? 0) + amount);
      if (id.startsWith('yt-')) {
        const raw = id.slice(3);
        map.set(raw, (map.get(raw) ?? 0) + amount);
      } else {
        map.set(`yt-${id}`, (map.get(`yt-${id}`) ?? 0) + amount);
      }
    };

    if (sig.type === 'completed') {
      // Completed listen (>=80%): boost artist (+2.5) and track (+2.5)
      artistWeights.set(normArtist, (artistWeights.get(normArtist) ?? 0) + 2.5 * decay);
      addScore(completedTrackBonus, sig.trackId, 2.5 * decay);
    } else if (sig.type === 'partial') {
      // Partial listen (20% - 80%): mild positive artist preference (+0.8)
      artistWeights.set(normArtist, (artistWeights.get(normArtist) ?? 0) + 0.8 * decay);
    } else if (sig.type === 'early_skip') {
      // Early skip (<min(15s, 20%)): penalize track (-3.0) and artist (-0.8)
      addScore(earlySkipPenalties, sig.trackId, 3.0 * decay);
      const curWeight = artistWeights.get(normArtist) ?? 0;
      if (curWeight > 0) {
        artistWeights.set(normArtist, Math.max(0, curWeight - 0.8 * decay));
      }
    }
  }

  const sortedArtists = Array.from(artistWeights.entries())
    .filter(([norm]) => !isDirtyOrJunkTrack({ artist: originalArtistCasing.get(norm) ?? norm }))
    .sort((a, b) => b[1] - a[1])
    .map(([norm]) => originalArtistCasing.get(norm) ?? norm);

  const topArtists = sortedArtists.slice(0, 3);
  const primaryArtist = topArtists[0];
  const primaryNorm = primaryArtist ? normalizeArtist(primaryArtist) : '';

  // Build candidate tracks & category/shelf associations
  const candidateTracks: Track[] = [];
  const trackShelfMap = new Map<string, string>();
  const trackCategoryMap = new Map<string, string>();
  const seenIds = new Set<string>();
  const excludedSet = new Set<string>();
  for (const rawId of excludeTrackIds) {
    for (const key of normalizeMixTrackKeys(rawId, null)) {
      excludedSet.add(key);
    }
  }
  const isTrackExcluded = (t: Track): boolean =>
    normalizeMixTrackKeys(t.id, t.youtube_id).some((key) => excludedSet.has(key));

  for (const shelf of catalog) {
    for (const track of shelf.tracks) {
      if (isTestCCBYTrack(track)) continue;
      if (!seenIds.has(track.id)) {
        seenIds.add(track.id);
        candidateTracks.push(track);
        trackShelfMap.set(track.id, shelf.id);
        if (shelf.category) trackCategoryMap.set(track.id, shelf.category);
      }
    }
  }

  // Favorite tracks and shelves
  const favoriteTrackIds = new Set(favorites.filter((t) => !isDirtyOrJunkTrack(t)).map((t) => t.id));
  const recentTop3Ids = new Set(cleanRecentPlayed.slice(0, 3).map((t) => t.id));
  const recentAllIds = new Set([
    ...cleanRecentPlayed.map((t) => t.id),
    ...cleanRecentPlayed.map((t) => t.youtube_id || '').filter(Boolean)
  ]);
  const favoriteShelves = new Set<string>();
  const userPreferredCategories = new Map<string, number>();

  for (const fav of favorites) {
    if (isDirtyOrJunkTrack(fav)) continue;
    const sId = trackShelfMap.get(fav.id);
    if (sId) favoriteShelves.add(sId);
    const cat = trackCategoryMap.get(fav.id);
    if (cat) userPreferredCategories.set(cat, (userPreferredCategories.get(cat) ?? 0) + 1.5);
  }
  for (const rec of cleanRecentPlayed) {
    const cat = trackCategoryMap.get(rec.id);
    if (cat) userPreferredCategories.set(cat, (userPreferredCategories.get(cat) ?? 0) + 1.0);
  }

  // Score candidate tracks across 3 tiers
  const scored = candidateTracks.map((track) => {
    const norm = normalizeArtist(track.artist);
    let score = 0;

    // Heavily demote excluded tracks if user requested reroll with excludeTrackIds
    if (isTrackExcluded(track)) {
      score -= 100;
    }

    // Tier (a): Exact artist and cluster affinity (bài hợp gu chưa nghe gần đây)
    if (artistWeights.has(norm)) {
      score += (artistWeights.get(norm) ?? 0) * 3.0;
      if (!recentAllIds.has(track.id) && (!track.youtube_id || !recentAllIds.has(track.youtube_id))) {
        score += 2.5; // Chưa nghe gần đây
      }
    }

    const cluster = primaryNorm ? LOWERCASE_CLUSTERS.get(primaryNorm) : undefined;
    if (cluster?.includes(norm)) {
      score += 5.0;
    }

    for (const topA of topArtists) {
      const topNorm = normalizeArtist(topA);
      if (LOWERCASE_CLUSTERS.get(topNorm)?.includes(norm)) {
        score += 2.5;
      }
    }

    // Tier (b): Category / genre affinity for tracks with matching mood
    const trackCategory = trackCategoryMap.get(track.id);
    if (trackCategory && userPreferredCategories.has(trackCategory)) {
      score += (userPreferredCategories.get(trackCategory) ?? 0) * 1.5;
    }

    // Shelf affinity
    const sId = trackShelfMap.get(track.id);
    if (sId && favoriteShelves.has(sId)) {
      score += 2.5;
    }

    // Interaction signal boosts/penalties
    const getSignalVal = (map: Map<string, number>) => {
      let val = map.get(track.id) ?? 0;
      if (track.youtube_id) {
        val = Math.max(val, map.get(track.youtube_id) ?? 0, map.get(`yt-${track.youtube_id}`) ?? 0);
      }
      if (track.id.startsWith('yt-')) {
        val = Math.max(val, map.get(track.id.slice(3)) ?? 0);
      }
      return val;
    };
    const bonus = getSignalVal(completedTrackBonus);
    const penalty = getSignalVal(earlySkipPenalties);

    score += bonus * 1.5;
    score -= penalty * 5.0; // Phạt mạnh bài early_skip

    // Favorites bonus
    if (favoriteTrackIds.has(track.id) || (track.youtube_id && favoriteTrackIds.has(track.youtube_id))) {
      score += 3.5;
    }

    // Penalize tracks that just played in the last 3 turns
    if (recentTop3Ids.has(track.id) || (track.youtube_id && recentTop3Ids.has(track.youtube_id))) {
      score -= 8.0;
    }

    // Deterministic pseudo-random seed jitter for reroll variety
    if (seed > 0) {
      let hash = 0;
      const keyStr = track.id + (track.youtube_id || '');
      for (let i = 0; i < keyStr.length; i++) {
        hash = (hash * 31 + keyStr.charCodeAt(i) + seed) % 100;
      }
      score += (hash / 20.0);
    }

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // When excludeTrackIds has data, push unshown tracks to the front, only repeating if unshown candidates run out
  let candidatePool: typeof scored;
  if (excludedSet.size > 0) {
    const unshown = scored.filter((item) => !isTrackExcluded(item.track));
    const shown = scored.filter((item) => isTrackExcluded(item.track));
    candidatePool = unshown.length >= 10 ? unshown : [...unshown, ...shown];
  } else {
    candidatePool = [...scored];
  }

  // MMR diversity selection: max 2 tracks per artist, and prevent adjacent duplicates
  const artistCounts = new Map<string, number>();
  const mmrSelected: Track[] = [];
  let previousArtistNorm = '';
  const listenedTrackIds = new Set([
    ...recentPlayed.map((t) => t.id),
    ...recentPlayed.map((t) => t.youtube_id || '').filter(Boolean),
    ...signals.map((s) => s.trackId)
  ]);

  while (mmrSelected.length < 10 && candidatePool.length > 0) {
    const isSerendipitySlot = (mmrSelected.length === 8 || mmrSelected.length === 9) && candidatePool.length > 5;
    let chosenIdx = -1;

    if (isSerendipitySlot) {
      // Tier (c): 20% fresh discovery never listened before
      chosenIdx = candidatePool.findIndex((item) => {
        const art = normalizeArtist(item.track.artist);
        const isFreshDiscovery = !listenedTrackIds.has(item.track.id) && (!item.track.youtube_id || !listenedTrackIds.has(item.track.youtube_id));
        return isFreshDiscovery && art !== previousArtistNorm && (artistCounts.get(art) ?? 0) === 0;
      });
    }

    if (chosenIdx < 0) {
      chosenIdx = candidatePool.findIndex((item) => {
        const art = normalizeArtist(item.track.artist);
        const count = artistCounts.get(art) ?? 0;
        return count < 2 && (mmrSelected.length === 0 || art !== previousArtistNorm);
      });
    }

    if (chosenIdx >= 0) {
      const chosen = candidatePool.splice(chosenIdx, 1)[0];
      const art = normalizeArtist(chosen.track.artist);
      mmrSelected.push(chosen.track);
      artistCounts.set(art, (artistCounts.get(art) ?? 0) + 1);
      previousArtistNorm = art;
    } else {
      const fallbackIdx = candidatePool.findIndex((item) => {
        const art = normalizeArtist(item.track.artist);
        return (artistCounts.get(art) ?? 0) < 2;
      });
      if (fallbackIdx >= 0) {
        const chosen = candidatePool.splice(fallbackIdx, 1)[0];
        const art = normalizeArtist(chosen.track.artist);
        mmrSelected.push(chosen.track);
        artistCounts.set(art, (artistCounts.get(art) ?? 0) + 1);
        previousArtistNorm = art;
      } else {
        const chosen = candidatePool.shift()!;
        mmrSelected.push(chosen.track);
        previousArtistNorm = normalizeArtist(chosen.track.artist);
      }
    }
  }

  let recommendedTracks = mmrSelected;

  // Cold-start balanced mix across diverse genres if no listening history/profile exists
  if (topArtists.length === 0) {
    const categories: ('vpop' | 'chill' | 'energy' | 'international' | 'kpop')[] = [
      'vpop', 'chill', 'energy', 'international', 'kpop'
    ];
    const genreBalanced: Track[] = [];
    const usedIds = new Set<string>();
    const tracksByCategory = new Map<string, Track[]>();
    for (const cat of categories) {
      const merged = catalog
        .filter((s) => s.category === cat)
        .flatMap((s) => s.tracks);
      const uniqueCat = new Map<string, Track>();
      for (const track of merged) {
        const key = track.youtube_id || track.id;
        if (!uniqueCat.has(key) && !isDirtyOrJunkTrack(track)) {
          uniqueCat.set(key, track);
        }
      }
      tracksByCategory.set(cat, [...uniqueCat.values()]);
    }

    for (let round = 0; round < 3 && genreBalanced.length < 10; round++) {
      for (const cat of categories) {
        const catTracks = tracksByCategory.get(cat) ?? [];
        const avail = catTracks.filter((t) => !usedIds.has(t.id) && !isTrackExcluded(t));
        if (avail.length > 0) {
          const offset = (seed + round) % avail.length;
          const picked = avail[offset] || avail[0];
          if (picked && !usedIds.has(picked.id)) {
            usedIds.add(picked.id);
            genreBalanced.push(picked);
            if (genreBalanced.length >= 10) break;
          }
        }
      }
    }
    recommendedTracks = genreBalanced.length >= 6 ? genreBalanced.slice(0, 10) : mmrSelected;
  }

  const cleanedTopArtists = topArtists.filter((a) => !isDirtyOrJunkTrack({ artist: a }));
  const madeForYouSubtitle = cleanedTopArtists.length > 0
    ? `Dựa trên sở thích của bạn: ${cleanedTopArtists.join(', ')}`
    : userPreferredCategories.size > 0
    ? 'Được tuyển chọn theo các thể loại bạn thường nghe'
    : 'Bắt đầu nghe và yêu thích bài hát để cá nhân hóa đề xuất này';

  const madeForYouShelf: CuratedShelfData = {
    id: 'user_personalized_mix',
    title: `Dành riêng cho ${userGreetingName}`,
    subtitle: madeForYouSubtitle,
    category: 'vpop',
    moodTags: ['for_you', 'personalized', 'recommendation'],
    tracks: recommendedTracks
  };

  // Artist Spotlight Shelf if user has a clear primary artist
  let artistSpotlightShelf: CuratedShelfData | null = null;
  if (primaryArtist) {
    const artistRelated = candidateTracks.filter((t) => {
      const art = normalizeArtist(t.artist);
      return art === primaryNorm || LOWERCASE_CLUSTERS.get(primaryNorm)?.includes(art);
    });

    const filteredRelated = artistRelated.filter((t) => !isTrackExcluded(t));
    const pool = filteredRelated.length >= 4 ? filteredRelated : artistRelated;
    const offset = seed > 0 ? (seed % Math.max(1, pool.length)) : 0;
    const rotated = offset > 0 ? [...pool.slice(offset), ...pool.slice(0, offset)] : pool;

    if (rotated.length >= 4) {
      artistSpotlightShelf = {
        id: `spotlight_${primaryArtist.toLowerCase().replace(/\s+/g, '_')}`,
        title: `Tâm điểm: ${primaryArtist}`,
        subtitle: `Những ca khúc chọn lọc từ ${primaryArtist} và các nghệ sĩ tương đồng`,
        tracks: rotated.slice(0, 10)
      };
    }
  }

  // Jump Back In Shelf from clean recentPlayed
  let recentShelf: CuratedShelfData | null = null;
  if (cleanRecentPlayed.length > 0) {
    recentShelf = {
      id: 'recently_played_shelf',
      title: 'Nghe lại gần đây',
      subtitle: 'Tiếp tục giai điệu bạn vừa thưởng thức',
      tracks: cleanRecentPlayed.slice(0, 10)
    };
  }

  return {
    hasProfile: true,
    algorithmVersion: 'v2-time-decay-mmr',
    userGreetingName,
    topArtists,
    madeForYouShelf,
    artistSpotlightShelf,
    recentShelf
  };
}

function trackCanonicalKey(track: { id: string; provider?: string; youtube_id?: string | null }): string {
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (rawYt && (track.provider === 'youtube' || Boolean(track.youtube_id) || track.id.startsWith('yt-'))) {
    return `yt:${resolveOfficialYouTubeId(rawYt)}`;
  }
  if (!track.provider || track.provider === 'youtube') {
    const resolved = resolveOfficialYouTubeId(track.id);
    if (/^[a-zA-Z0-9_-]{11}$/.test(resolved)) return `yt:${resolved}`;
  }
  return `id:${track.id}`;
}

const CLEAN_PLAYLIST_RECOMMENDATION_POOL: readonly { track: Track; category?: string }[] = (() => {
  const seen = new Set<string>();
  const items: Array<{ track: Track; category?: string }> = [];
  const push = (track: Track, category?: string) => {
    if (isDirtyOrJunkTrack(track)) return;
    const key = trackCanonicalKey(track);
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ track, category });
  };
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) push(track, shelf.category);
  }
  for (const album of CURATED_ALBUMS) {
    for (const track of albumTracksToAllPlayable(album.tracks ?? [], album.cover_url)) {
      push(track);
    }
  }
  return items;
})();

export function getPlaylistTrackRecommendations(
  playlistVideos: ReadonlyArray<{ id: string; artist?: string; provider?: string; youtube_id?: string }>,
  favorites: readonly Track[] = [],
  seed = 0,
  limit = 6,
): Track[] {
  const inPlaylist = new Set(playlistVideos.map((v) => trackCanonicalKey(v)));
  const artistCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  const seedItems = playlistVideos.length > 0 ? playlistVideos : favorites;
  for (const item of seedItems) {
    if (!item.artist) continue;
    const norm = normalizeArtist(item.artist);
    if (norm && !isDirtyOrJunkTrack({ artist: item.artist })) {
      artistCounts.set(norm, (artistCounts.get(norm) ?? 0) + 1);
    }
  }

  for (const { track, category } of CLEAN_PLAYLIST_RECOMMENDATION_POOL) {
    if (!category) continue;
    const key = trackCanonicalKey(track);
    if (inPlaylist.has(key) || artistCounts.has(normalizeArtist(track.artist))) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
    }
  }

  const eligible = CLEAN_PLAYLIST_RECOMMENDATION_POOL.filter(({ track }) => !inPlaylist.has(trackCanonicalKey(track)));
  const scored = eligible.map(({ track, category }) => {
    const normArt = normalizeArtist(track.artist);
    let score = (artistCounts.get(normArt) ?? 0) * 5;
    for (const [seedArt, weight] of artistCounts) {
      if (LOWERCASE_CLUSTERS.get(seedArt)?.includes(normArt)) {
        score += weight * 3;
      }
    }
    if (category && categoryCounts.has(category)) {
      score += (categoryCounts.get(category) ?? 0) * 1.5;
    }
    if (seed > 0) {
      let hash = 0;
      const keyStr = `${track.id}:${seed}`;
      for (let i = 0; i < keyStr.length; i++) {
        hash = (hash * 31 + keyStr.charCodeAt(i)) % 97;
      }
      score += hash / 18;
    }
    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const windowSize = Math.min(scored.length, Math.max(limit * 3, limit));
  const pool = scored.slice(0, windowSize).map((item) => item.track);
  if (seed > 0 && pool.length > limit) {
    const shift = (seed * 3) % pool.length;
    return [...pool.slice(shift), ...pool.slice(0, shift)].slice(0, limit);
  }
  return pool.slice(0, limit);
}

export function getArtistReleaseRadarLocalTracks({
  topArtists,
  recentTrackIds = [],
  excludeTrackIds = [],
  variant = 0,
  limit = 12,
}: {
  topArtists: readonly string[];
  recentTrackIds?: readonly string[];
  excludeTrackIds?: readonly string[];
  variant?: number;
  limit?: number;
}): Track[] {
  if (topArtists.length === 0) return [];

  const topNorms = new Set(topArtists.map((a) => normalizeArtist(a)).filter(Boolean));
  if (topNorms.size === 0) return [];

  const clusterNorms = new Set<string>();
  for (const norm of topNorms) {
    for (const related of LOWERCASE_CLUSTERS.get(norm) ?? []) {
      if (!topNorms.has(related)) clusterNorms.add(related);
    }
  }

  const recentSet = new Set<string>();
  for (const rawId of recentTrackIds) {
    for (const key of normalizeMixTrackKeys(rawId, null)) {
      recentSet.add(key);
    }
  }
  const excludeSet = new Set<string>();
  for (const rawId of excludeTrackIds) {
    for (const key of normalizeMixTrackKeys(rawId, null)) {
      excludeSet.add(key);
    }
  }
  const isInSet = (t: Track, set: ReadonlySet<string>): boolean =>
    normalizeMixTrackKeys(t.id, t.youtube_id).some((key) => set.has(key));

  // Pull deep album cuts first, then curated shelves
  const seenKeys = new Set<string>();
  const exactFresh: Track[] = [];
  const clusterFresh: Track[] = [];
  const exactFallback: Track[] = [];
  const clusterFallback: Track[] = [];

  const inspectTrack = (track: Track) => {
    if (isDirtyOrJunkTrack(track)) return;
    const key = trackCanonicalKey(track);
    if (seenKeys.has(key)) return;
    const artNorm = normalizeArtist(track.artist);
    const isExact = topNorms.has(artNorm);
    const isCluster = !isExact && clusterNorms.has(artNorm);
    if (!isExact && !isCluster) return;

    seenKeys.add(key);
    const isSuppressed = isInSet(track, recentSet) || isInSet(track, excludeSet);
    if (isExact) {
      if (isSuppressed) exactFallback.push(track);
      else exactFresh.push(track);
    } else {
      if (isSuppressed) clusterFallback.push(track);
      else clusterFresh.push(track);
    }
  };

  for (const album of CURATED_ALBUMS) {
    for (const track of albumTracksToAllPlayable(album.tracks ?? [], album.cover_url)) {
      inspectTrack(track);
    }
  }
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) {
      inspectTrack(track);
    }
  }

  const rotate = (list: Track[], step: number): Track[] => {
    if (step <= 0 || list.length <= 1) return list;
    const offset = step % list.length;
    return offset === 0 ? list : [...list.slice(offset), ...list.slice(0, offset)];
  };

  const step = Math.max(0, Math.trunc(variant)) * 3;
  return [
    ...rotate(exactFresh, step),
    ...rotate(clusterFresh, step),
    ...rotate(exactFallback, step),
    ...rotate(clusterFallback, step),
  ].slice(0, limit);
}
