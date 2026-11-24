// apps/web/src/player/personalRecommender.ts
import type { Track } from '@swmusic/contracts';
import type { AccountUser } from '../account/client';
import { ALL_CURATED_SHELVES, type CuratedShelfData } from '../data/curatedTracks';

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

  for (const track of favorites) {
    const rawArtist = cleanArtistName(track.artist);
    const norm = normalizeArtist(rawArtist);
    if (!originalArtistCasing.has(norm)) originalArtistCasing.set(norm, rawArtist);
    artistWeights.set(norm, (artistWeights.get(norm) ?? 0) + 3.5);
  }

  for (let i = 0; i < recentPlayed.length; i++) {
    const track = recentPlayed[i];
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
      // Early skip (<min(15s, 20%)): penalize track (-2.0) and artist (-0.6)
      addScore(earlySkipPenalties, sig.trackId, 2.0 * decay);
      const curWeight = artistWeights.get(normArtist) ?? 0;
      if (curWeight > 0) {
        artistWeights.set(normArtist, Math.max(0, curWeight - 0.6 * decay));
      }
    }
  }

  const sortedArtists = Array.from(artistWeights.entries())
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
  const excludedSet = new Set(excludeTrackIds);

  for (const shelf of catalog) {
    for (const track of shelf.tracks) {
      if (!seenIds.has(track.id)) {
        seenIds.add(track.id);
        candidateTracks.push(track);
        trackShelfMap.set(track.id, shelf.id);
        if (shelf.category) trackCategoryMap.set(track.id, shelf.category);
      }
    }
  }

  // Favorite tracks and shelves
  const favoriteTrackIds = new Set(favorites.map((t) => t.id));
  const recentTop3Ids = new Set(recentPlayed.slice(0, 3).map((t) => t.id));
  const favoriteShelves = new Set<string>();
  const userPreferredCategories = new Map<string, number>();

  for (const fav of favorites) {
    const sId = trackShelfMap.get(fav.id);
    if (sId) favoriteShelves.add(sId);
    const cat = trackCategoryMap.get(fav.id);
    if (cat) userPreferredCategories.set(cat, (userPreferredCategories.get(cat) ?? 0) + 1.5);
  }
  for (const rec of recentPlayed) {
    const cat = trackCategoryMap.get(rec.id);
    if (cat) userPreferredCategories.set(cat, (userPreferredCategories.get(cat) ?? 0) + 1.0);
  }

  // Score candidate tracks
  const scored = candidateTracks.map((track) => {
    const norm = normalizeArtist(track.artist);
    let score = 0;

    // Heavily demote excluded tracks if user requested reroll with excludeTrackIds
    if (excludedSet.has(track.id) || (track.youtube_id && excludedSet.has(track.youtube_id))) {
      score -= 50;
    }

    // Exact artist affinity
    if (artistWeights.has(norm)) {
      score += (artistWeights.get(norm) ?? 0) * 2.5;
    }

    // Cluster affinity (case-insensitive)
    const cluster = primaryNorm ? LOWERCASE_CLUSTERS.get(primaryNorm) : undefined;
    if (cluster?.includes(norm)) {
      score += 4.5;
    }

    for (const topA of topArtists) {
      const topNorm = normalizeArtist(topA);
      if (LOWERCASE_CLUSTERS.get(topNorm)?.includes(norm)) {
        score += 2.0;
      }
    }

    // Category / genre affinity for artists outside the defined clusters
    const trackCategory = trackCategoryMap.get(track.id);
    if (trackCategory && userPreferredCategories.has(trackCategory)) {
      score += (userPreferredCategories.get(trackCategory) ?? 0);
    }

    // Shelf affinity
    const sId = trackShelfMap.get(track.id);
    if (sId && favoriteShelves.has(sId)) {
      score += 2.5;
    }

    // Interaction signal boosts/penalties: check both track.id, track.youtube_id and yt- prefix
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

    score += bonus;
    score -= penalty;

    // Favorites slight bonus
    if (favoriteTrackIds.has(track.id) || (track.youtube_id && favoriteTrackIds.has(track.youtube_id))) {
      score += 3.5;
    }

    // Penalize tracks that just played in the last 3 turns
    if (recentTop3Ids.has(track.id) || (track.youtube_id && recentTop3Ids.has(track.youtube_id))) {
      score -= 5.0;
    }

    // Deterministic pseudo-random seed jitter for reroll variety
    if (seed > 0) {
      let hash = 0;
      const keyStr = track.id + (track.youtube_id || '');
      for (let i = 0; i < keyStr.length; i++) {
        hash = (hash * 31 + keyStr.charCodeAt(i) + seed) % 100;
      }
      score += (hash / 50.0);
    }

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // MMR diversity selection: max 2 tracks per artist, and prevent adjacent duplicates
  const artistCounts = new Map<string, number>();
  const mmrSelected: Track[] = [];
  const candidatePool = [...scored];
  let previousArtistNorm = '';

  while (mmrSelected.length < 10 && candidatePool.length > 0) {
    const isSerendipitySlot = (mmrSelected.length === 8 || mmrSelected.length === 9) && candidatePool.length > 5;
    let chosenIdx = -1;

    if (isSerendipitySlot) {
      chosenIdx = candidatePool.findIndex((item, idx) => {
        if (idx < 3) return false;
        const art = normalizeArtist(item.track.artist);
        return art !== previousArtistNorm && (artistCounts.get(art) ?? 0) === 0;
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

    for (let round = 0; round < 2; round++) {
      for (const cat of categories) {
        const shelf = catalog.find((s) => s.category === cat) || catalog[0];
        if (shelf) {
          const avail = shelf.tracks.filter((t) => !usedIds.has(t.id) && !excludedSet.has(t.id) && (!t.youtube_id || !excludedSet.has(t.youtube_id)));
          const offset = (seed + round) % Math.max(1, avail.length);
          const picked = avail[offset] || avail[0];
          if (picked && !usedIds.has(picked.id)) {
            usedIds.add(picked.id);
            genreBalanced.push(picked);
          }
        }
      }
    }
    recommendedTracks = genreBalanced.length >= 6 ? genreBalanced.slice(0, 10) : candidateTracks.slice(0, 10);
  }

  const madeForYouSubtitle = topArtists.length > 0
    ? `Dựa trên sở thích của bạn: ${topArtists.join(', ')}`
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

    const filteredRelated = artistRelated.filter(
      (t) => !excludedSet.has(t.id) && (!t.youtube_id || !excludedSet.has(t.youtube_id))
    );
    const pool = filteredRelated.length >= 4 ? filteredRelated : artistRelated;
    const offset = seed > 0 ? (seed % Math.max(1, pool.length)) : 0;
    const rotated = offset > 0 ? [...pool.slice(offset), ...pool.slice(0, offset)] : pool;

    if (rotated.length >= 4) {
      artistSpotlightShelf = {
        id: `spotlight_${primaryArtist.toLowerCase().replace(/\s+/g, '_')}`,
        title: `Gợi ý từ ${primaryArtist}`,
        subtitle: `Những ca khúc chọn lọc từ ${primaryArtist} và các nghệ sĩ tương đồng`,
        tracks: rotated.slice(0, 10)
      };
    }
  }

  // Jump Back In Shelf from recentPlayed
  let recentShelf: CuratedShelfData | null = null;
  if (recentPlayed.length > 0) {
    recentShelf = {
      id: 'recently_played_shelf',
      title: 'Nghe lại gần đây',
      subtitle: 'Tiếp tục giai điệu bạn vừa thưởng thức',
      tracks: recentPlayed.slice(0, 10)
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
