// apps/web/src/player/personalRecommender.ts
import type { Track } from '@swmusic/contracts';
import type { AccountUser } from '../account/client';
import { ALL_CURATED_SHELVES, type CuratedShelfData } from '../data/curatedTracks';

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

export interface PersonalizedRecommendationResult {
  hasProfile: boolean;
  userGreetingName: string;
  topArtists: string[];
  madeForYouShelf: CuratedShelfData | null;
  artistSpotlightShelf: CuratedShelfData | null;
  recentShelf: CuratedShelfData | null;
}

function cleanArtistName(raw: string): string {
  return raw.split(/\s+(?:ft\.?|x|&)\s+/i)[0].trim();
}

export function computePersonalizedRecommendations({
  user,
  favorites = [],
  recentPlayed = [],
  catalog = ALL_CURATED_SHELVES,
  seed = 0
}: {
  user: AccountUser | null;
  favorites?: Track[];
  recentPlayed?: Track[];
  catalog?: CuratedShelfData[];
  seed?: number;
}): PersonalizedRecommendationResult {
  if (!user) {
    return {
      hasProfile: false,
      userGreetingName: '',
      topArtists: [],
      madeForYouShelf: null,
      artistSpotlightShelf: null,
      recentShelf: null
    };
  }

  const userGreetingName =
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'bạn';

  // Extract artist weights from favorites and recent plays
  const artistWeights = new Map<string, number>();

  for (const track of favorites) {
    const mainArtist = cleanArtistName(track.artist);
    artistWeights.set(mainArtist, (artistWeights.get(mainArtist) ?? 0) + 3.0);
  }

  for (let i = 0; i < recentPlayed.length; i++) {
    const track = recentPlayed[i];
    const mainArtist = cleanArtistName(track.artist);
    const recencyWeight = 2.0 * Math.pow(0.92, i);
    artistWeights.set(mainArtist, (artistWeights.get(mainArtist) ?? 0) + recencyWeight);
  }

  const sortedArtists = Array.from(artistWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([artist]) => artist);

  const topArtists = sortedArtists.slice(0, 3);
  const primaryArtist = topArtists[0];

  // Build pool of candidate tracks from catalog
  const candidateTracks: Track[] = [];
  const trackShelfMap = new Map<string, string>();
  const seenIds = new Set<string>();

  for (const shelf of catalog) {
    for (const track of shelf.tracks) {
      if (!seenIds.has(track.id)) {
        seenIds.add(track.id);
        candidateTracks.push(track);
        trackShelfMap.set(track.id, shelf.id);
      }
    }
  }

  // Set of favorite track IDs
  const favoriteTrackIds = new Set(favorites.map((t) => t.id));
  // Most recent 3 track IDs to de-prioritize immediate repetitions
  const recentTop3Ids = new Set(recentPlayed.slice(0, 3).map((t) => t.id));

  // Determine favorite shelves
  const favoriteShelves = new Set<string>();
  for (const fav of favorites) {
    const sId = trackShelfMap.get(fav.id);
    if (sId) favoriteShelves.add(sId);
  }

  // Score candidates
  const scored = candidateTracks.map((track) => {
    const mainArtist = cleanArtistName(track.artist);
    let score = 0;

    // Exact artist affinity
    if (artistWeights.has(mainArtist)) {
      score += (artistWeights.get(mainArtist) ?? 0) * 2.5;
    }

    // Cluster affinity
    if (primaryArtist && ARTIST_CLUSTERS[primaryArtist]?.includes(mainArtist)) {
      score += 4.5;
    }

    for (const topA of topArtists) {
      if (ARTIST_CLUSTERS[topA]?.includes(mainArtist)) {
        score += 2.0;
      }
    }

    // Shelf affinity
    const sId = trackShelfMap.get(track.id);
    if (sId && favoriteShelves.has(sId)) {
      score += 2.5;
    }

    // Is it a favorite? Keep some familiar songs
    if (favoriteTrackIds.has(track.id)) {
      score += 3.0;
    }

    // Penalize tracks that just played in the last 3 turns to encourage fresh variety
    if (recentTop3Ids.has(track.id)) {
      score -= 5.0;
    }

    // Add tiny deterministic pseudo-random jitter based on track id + seed
    if (seed > 0) {
      let hash = 0;
      for (let i = 0; i < track.id.length; i++) {
        hash = (hash * 31 + track.id.charCodeAt(i) + seed) % 100;
      }
      score += (hash / 50.0);
    }

    return { track, score };
  });

  // Sort descending by recommendation score
  scored.sort((a, b) => b.score - a.score);

  // If user has virtually no signals (new user with 0 favorites, 0 history)
  let recommendedTracks = scored.slice(0, 12).map((s) => s.track);
  if (topArtists.length === 0) {
    // Curate a balanced welcome mix
    recommendedTracks = candidateTracks.slice(0, 10);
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
      const art = cleanArtistName(t.artist);
      return art === primaryArtist || ARTIST_CLUSTERS[primaryArtist]?.includes(art);
    });

    if (artistRelated.length >= 4) {
      artistSpotlightShelf = {
        id: `spotlight_${primaryArtist.toLowerCase().replace(/\s+/g, '_')}`,
        title: `Gợi ý từ ${primaryArtist}`,
        subtitle: `Những ca khúc chọn lọc từ ${primaryArtist} và các nghệ sĩ tương đồng`,
        tracks: artistRelated.slice(0, 10)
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
    userGreetingName,
    topArtists,
    madeForYouShelf,
    artistSpotlightShelf,
    recentShelf
  };
}
