// apps/web/src/player/dailyMixEngine.ts
import type { Track } from '@swmusic/contracts';
import {
  SPOTIFY_VPOP_HITS,
  PHUNG_KHANH_LINH_SHELF,
  VPOP_HOT_TREND_SHELF,
  INDIE_VIET_SHELF,
  GLOBAL_HOT_TREND_SHELF,
  THE_WEEKND_SHELF,
  DOJA_CAT_SHELF,
  KPOP_HITS_SHELF,
  POP_DANCE_ENERGY_SHELF
} from '../data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import { resolveOfficialYouTubeId, youtubeTrackSelection, youtubeWatchUrl } from './trackSources';

const YOUTUBE_ID_TO_ALBUM_COVER = (() => {
  const map = new Map<string, string>();
  for (const album of CURATED_ALBUMS) {
    if (!album.cover_url || album.cover_url.includes('i.ytimg.com')) continue;
    for (const trk of album.tracks) {
      if (trk.provider === 'youtube' && trk.provider_track_id && !map.has(trk.provider_track_id)) {
        map.set(trk.provider_track_id, album.cover_url);
      }
    }
  }
  return map;
})();

function resolveMixCoverImage(tracks: Track[]): string | undefined {
  const first = tracks[0];
  if (first) {
    const firstYtId = first.youtube_id ?? youtubeTrackSelection(first)?.id;
    const firstAlbumCover = firstYtId ? YOUTUBE_ID_TO_ALBUM_COVER.get(firstYtId) : undefined;
    if (firstAlbumCover) return firstAlbumCover;
    if (first.artwork_url && !first.artwork_url.includes('i.ytimg.com')) return first.artwork_url;
  }
  for (const track of tracks) {
    const ytId = track.youtube_id ?? youtubeTrackSelection(track)?.id;
    const albumCover = ytId ? YOUTUBE_ID_TO_ALBUM_COVER.get(ytId) : undefined;
    if (albumCover) return albumCover;
  }
  return tracks.find((track) => track.artwork_url)?.artwork_url ?? undefined;
}

export interface DailyMix {
  id: string;
  title: string;
  mixNumber: number;
  subtitle: string;
  recommendationReason?: string;
  gradient: string;
  accentColor: string;
  coverImage?: string;
  tracks: Track[];
  date: string;
}

export interface DailyMixOptions {
  excludeTrackIds?: string[];
  selectedMood?: string;
}

const dayMs = 24 * 60 * 60 * 1000;
const vietnamOffsetMs = 7 * 60 * 60 * 1000;
const mixSize = 8;

// All listeners get the same edition of a mix at midnight in Vietnam (UTC+7).
export function getTodayDateString(d: Date = new Date()): string {
  return new Date(d.getTime() + vietnamOffsetMs).toISOString().slice(0, 10);
}

export function millisecondsUntilVietnamDayChanges(d: Date = new Date()): number {
  const vietnamTime = d.getTime() + vietnamOffsetMs;
  return (Math.floor(vietnamTime / dayMs) + 1) * dayMs - vietnamTime;
}

/**
 * Simple 32-bit integer hash from string
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Seeded pseudorandom number generator (Mulberry32)
 */
function createSeededRandom(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically shuffles an array using a seed
 */
function seededShuffle<T>(array: T[], seed: number): T[] {
  const result = [...array];
  const rng = createSeededRandom(seed);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function collectAlbumTracksByIds(albumIds: readonly string[]): Track[] {
  const idSet = new Set(albumIds);
  const list: Track[] = [];
  for (const album of CURATED_ALBUMS) {
    if (!idSet.has(album.release_id)) continue;
    const playable = albumTracksToAllPlayable(album.tracks ?? [], album.cover_url);
    for (const track of playable) {
      if (track.duration_ms > 0 && track.duration_ms < 60_000) continue;
      list.push(track);
    }
  }
  return list;
}

function collectAlbumTracksByCategories(categories: readonly string[]): Track[] {
  const catSet = new Set(categories);
  const list: Track[] = [];
  for (const album of CURATED_ALBUMS) {
    if ((album as { data_origin?: string }).data_origin === 'synthetic_fixture') continue;
    if (!album.category || !catSet.has(album.category)) continue;
    const playable = albumTracksToAllPlayable(album.tracks ?? [], album.cover_url);
    for (const track of playable) {
      if (track.duration_ms > 0 && track.duration_ms < 60_000) continue;
      list.push(track);
    }
  }
  return list;
}

export function normalizeMixTrackKeys(rawId?: string | null, rawYtId?: string | null): string[] {
  const keys = new Set<string>();
  const addKey = (val?: string | null) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    keys.add(trimmed);
    const bare = trimmed.startsWith('yt-') ? trimmed.slice(3) : trimmed;
    if (bare) {
      keys.add(bare);
      keys.add(`yt-${bare}`);
      const resolved = resolveOfficialYouTubeId(bare);
      if (resolved) {
        keys.add(resolved);
        keys.add(`yt-${resolved}`);
      }
    }
  };
  addKey(rawId);
  addKey(rawYtId);
  return [...keys];
}

const mixThemes = [
  {
    id: 'daily_mix_vpop',
    mixNumber: 1,
    title: 'Daily Mix 1',
    subtitle: 'V-Pop nhẹ nhàng & sâu lắng',
    recommendationReason: 'Những bản ballad êm dịu từ Hoàng Dũng, Phùng Khánh Linh, Vũ',
    gradient: 'linear-gradient(135deg, #0284c7 0%, #0369a1 52%, #082f49 100%)',
    accentColor: '#38bdf8',
    mood: 'vpop',
    pool: [
      ...SPOTIFY_VPOP_HITS.tracks,
      ...PHUNG_KHANH_LINH_SHELF.tracks,
      ...collectAlbumTracksByIds([
        'album_citopia',
        'album_yesteryear',
        'album_giua_mot_van_nguoi',
        'album_yen',
        'album_25_hoang_dung',
        'album_du_bao_thoi_tiet',
        'album_tan_mui',
      ]),
    ],
  },
  {
    id: 'daily_mix_genz',
    mixNumber: 2,
    title: 'Daily Mix 2',
    subtitle: 'V-Pop & nhịp điệu Gen Z',
    recommendationReason: 'Giai điệu bắt tai và năng lượng từ Sơn Tùng M-TP, Wren Evans, MONO',
    gradient: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 52%, #2e1065 100%)',
    accentColor: '#a78bfa',
    mood: 'genz',
    pool: [
      ...VPOP_HOT_TREND_SHELF.tracks,
      ...collectAlbumTracksByIds([
        'album_loichoi',
        'album_mtp_m_tp',
        'album_chung_ta_cua_tuong_lai',
        'album_ai_cung_phai_bat_dau_tu_dau_do',
        'album_22_mono',
      ]),
    ],
  },
  {
    id: 'daily_mix_international',
    mixNumber: 3,
    title: 'Daily Mix 3',
    subtitle: 'Pop quốc tế & Top Hits',
    recommendationReason: 'Bảng xếp hạng US-UK sôi động từ The Weeknd, Bruno Mars, Lady Gaga',
    gradient: 'linear-gradient(135deg, #059669 0%, #047857 52%, #022c22 100%)',
    accentColor: '#34d399',
    mood: 'international',
    pool: [
      ...GLOBAL_HOT_TREND_SHELF.tracks,
      ...THE_WEEKND_SHELF.tracks,
      ...DOJA_CAT_SHELF.tracks,
      ...POP_DANCE_ENERGY_SHELF.tracks,
      ...collectAlbumTracksByCategories(['international']),
    ],
  },
  {
    id: 'daily_mix_asian',
    mixNumber: 4,
    title: 'Daily Mix 4',
    subtitle: 'K-Pop & Asian Wave',
    recommendationReason: 'Giai điệu K-Pop hiện đại kết hợp Indie Việt mộc mạc từ BLACKPINK, Chillies, Vũ',
    gradient: 'linear-gradient(135deg, #e11d48 0%, #be123c 52%, #4c0519 100%)',
    accentColor: '#fb7185',
    mood: 'asian',
    pool: [
      ...KPOP_HITS_SHELF.tracks,
      ...INDIE_VIET_SHELF.tracks,
      ...collectAlbumTracksByCategories(['kpop', 'indie']),
    ],
  },
];

function youtubeCandidates(catalog: Track[]): Track[] {
  const candidates = new Map<string, Track>();
  for (const track of catalog) {
    if (track.provider !== 'youtube') continue;
    const video = youtubeTrackSelection(track);
    if (!video || candidates.has(video.id)) continue;
    const watchUrl = youtubeWatchUrl(video.id);
    if (!watchUrl) continue;
    candidates.set(video.id, {
      ...track,
      youtube_id: video.id,
      source_url: watchUrl,
      stream_url: undefined,
      streamable: false,
      analytics_allowed: false,
    });
  }
  return [...candidates.values()];
}

/** Builds daily editions from SW Music's editorial YouTube catalog. */
export function generateDailyMixes(
  dateStr: string = getTodayDateString(),
  salt: number | string = 0,
  options?: DailyMixOptions
): DailyMix[] {
  const variation = typeof salt === 'number' ? (Number.isSafeInteger(salt) ? Math.max(0, salt) : 0) : hashString(salt);
  const dayNumber = Math.floor((Date.parse(`${dateStr}T00:00:00Z`) || 0) / dayMs);
  const excludeSet = new Set<string>();
  for (const rawExcluded of options?.excludeTrackIds ?? []) {
    for (const k of normalizeMixTrackKeys(rawExcluded, null)) {
      excludeSet.add(k);
    }
  }
  const isTrackExcluded = (track: Track): boolean =>
    excludeSet.size > 0 && normalizeMixTrackKeys(track.id, track.youtube_id).some((k) => excludeSet.has(k));

  const filteredThemes = options?.selectedMood && options.selectedMood !== 'all'
    ? mixThemes.filter((t) => t.mood === options.selectedMood)
    : mixThemes;

  return filteredThemes.map(({pool, ...theme}) => {
    const mixNumber = theme.mixNumber;
    const allCandidates = youtubeCandidates(pool);

    const rotation = seededShuffle(allCandidates, hashString(theme.id));
    const position = rotation.length ? ((dayNumber % rotation.length + variation % rotation.length) % rotation.length + rotation.length) % rotation.length : 0;
    const first = rotation[position];
    // Keep the following opener out of this edition when the catalog is larger than the mix.
    const next = rotation.length > mixSize ? rotation[(position + 1) % rotation.length] : undefined;
    const rest = allCandidates.filter((track) => track !== first && track !== next);
    const orderedEdition = first ? [first, ...seededShuffle(rest, hashString(`${dateStr}_${variation}_${theme.id}`))] : [];

    // Prioritize fresh tracks over recently played tracks while keeping deterministic edition order
    const prioritized = excludeSet.size > 0
      ? [
          ...orderedEdition.filter((t) => !isTrackExcluded(t)),
          ...orderedEdition.filter((t) => isTrackExcluded(t)),
        ]
      : orderedEdition;
    const tracks = prioritized.slice(0, mixSize);

    return {
      ...theme,
      id: theme.id,
      title: theme.title,
      mixNumber,
      coverImage: resolveMixCoverImage(tracks),
      tracks,
      date: dateStr,
    };
  });
}
