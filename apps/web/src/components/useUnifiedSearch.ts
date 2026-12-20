import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isMusicTrackCandidate, type PlaybackContext, type Track } from '@swmusic/contracts';
import { getPlaybackProfile, usePlaybackProfile } from '../config/playbackProfile';
import type { AlbumDetailData, AlbumTrackItem } from './AlbumDetailView';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES, ALL_HOT_TRACKS } from '../data/curatedTracks';
import { youtubeCuratedSongPool } from '../data/youtubeDiscoveryCatalog';
import { normalizeMusicQuery, openCatalogShelves } from '../data/openCatalog';
import { splitArtistCredits } from '../player/artistDirectory';
import {
  cleanMusicTitle,
  parseYouTubeSelection,
  resolveOfficialYouTubeId,
  toYouTubeTrack,
  youtubeTrackSelection,
  type YouTubeSelection,
} from '../player/trackSources';

export function buildSearchableCatalogTracks(): Track[] {
  const seen = new Set<string>();
  const list: Track[] = [];
  const pushTrack = (track: Track) => {
    const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
    const key = (track.provider === 'youtube' || track.youtube_id) && rawYt
      ? `yt:${resolveOfficialYouTubeId(rawYt)}`
      : `id:${track.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      list.push(track);
    }
  };
  for (const track of ALL_HOT_TRACKS) pushTrack(track);
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) pushTrack(track);
  }
  for (const album of CURATED_ALBUMS) {
    for (const t of albumTracksToAllPlayable(album.tracks ?? [], album.cover_url)) {
      pushTrack({ ...t, album: t.album ?? album.release_title });
    }
  }
  for (const video of youtubeCuratedSongPool) {
    pushTrack(toYouTubeTrack(video, (video.duration_ms ?? 210000) / 1000));
  }
  for (const shelf of openCatalogShelves) {
    for (const track of shelf.tracks) {
      pushTrack({ ...track, album: track.album ?? shelf.title });
    }
  }
  return list;
}

export interface OnlineAlbumResult {
  id: string;
  title: string;
  artist: string;
  artwork_url: string | null;
  track_count?: number;
  source_url: string;
}

export const RECENT_SEARCH_KEY = 'swmusic.recent-searches';
export const RECENT_SEARCH_LIMIT = 8;

export type CommandPaletteItem =
  | {
      key: string;
      kind: 'direct';
      title: string;
      subtitle: string;
      artwork: string;
      isYouTubeThumb: boolean;
      badge: string;
      score: number;
      selection: YouTubeSelection;
      queueTrack?: Track;
    }
  | {
      key: string;
      kind: 'artist';
      title: string;
      subtitle: string;
      artwork?: string;
      isYouTubeThumb: boolean;
      badge: string;
      score: number;
      artistName: string;
      tracks: Track[];
    }
  | {
      key: string;
      kind: 'album';
      title: string;
      subtitle: string;
      artwork?: string;
      isYouTubeThumb: boolean;
      badge: string;
      score: number;
      album: AlbumDetailData;
      youtubePlaylist?: { id: string; watchUrl: string };
    }
  | {
      key: string;
      kind: 'library' | 'track';
      title: string;
      subtitle: string;
      artwork?: string | null;
      isYouTubeThumb: boolean;
      badge: string;
      score: number;
      track: Track;
      queueTrack: Track;
    };

export interface RichRecentSearch {
  key: string;
  kind: 'query' | CommandPaletteItem['kind'];
  title: string;
  subtitle: string;
  artwork?: string | null;
  isYouTubeThumb?: boolean;
  query: string;
  albumId?: string;
  track?: Track;
}

const VALID_RECENT_KINDS = new Set<RichRecentSearch['kind']>([
  'query',
  'direct',
  'artist',
  'album',
  'library',
  'track',
]);

function stripSerializableTrack(track?: Track): Track | undefined {
  if (!track) return undefined;
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration_ms: track.duration_ms,
    artwork_url: track.artwork_url ?? null,
    provider: track.provider,
    youtube_id: track.youtube_id,
    source_url: track.source_url,
    stream_url: track.stream_url,
    streamable: track.streamable,
    license_type: track.license_type,
    license_url: track.license_url,
    attribution_text: track.attribution_text,
    analytics_allowed: track.analytics_allowed,
  };
}

/** Reads swmusic.recent-searches from localStorage with backward compatibility for string arrays. */
export function readRichRecentSearches(): RichRecentSearch[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const list: RichRecentSearch[] = [];

    for (const entry of parsed) {
      if (typeof entry === 'string') {
        const term = entry.trim();
        if (!term || term.length > 120) continue;
        const key = `query:${normalizeMusicQuery(term) || term.toLocaleLowerCase('vi')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          key,
          kind: 'query',
          title: term,
          subtitle: 'Tìm kiếm gần đây',
          query: term,
        });
      } else if (entry && typeof entry === 'object') {
        const candidate = entry as Partial<RichRecentSearch>;
        const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
        const query = typeof candidate.query === 'string' && candidate.query.trim() ? candidate.query.trim() : title;
        if (!title || title.length > 240 || query.length > 120) continue;
        const kind = VALID_RECENT_KINDS.has(candidate.kind as RichRecentSearch['kind'])
          ? (candidate.kind as RichRecentSearch['kind'])
          : 'query';
        const key = typeof candidate.key === 'string' && candidate.key.trim()
          ? candidate.key.trim()
          : `${kind}:${normalizeMusicQuery(title) || title.toLocaleLowerCase('vi')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          key,
          kind,
          title,
          subtitle: typeof candidate.subtitle === 'string' && candidate.subtitle.trim()
            ? candidate.subtitle.trim()
            : 'Tìm kiếm gần đây',
          artwork: typeof candidate.artwork === 'string' ? candidate.artwork : null,
          isYouTubeThumb: Boolean(candidate.isYouTubeThumb),
          query,
          albumId: typeof candidate.albumId === 'string' ? candidate.albumId : undefined,
          track: candidate.track && typeof candidate.track === 'object' ? stripSerializableTrack(candidate.track) : undefined,
        });
      }
      if (list.length >= RECENT_SEARCH_LIMIT) break;
    }
    return list;
  } catch {
    return [];
  }
}

export function upsertRichRecentSearch(list: RichRecentSearch[], entry: RichRecentSearch): RichRecentSearch[] {
  const normKey = entry.key;
  return [entry, ...list.filter((item) => item.key !== normKey)].slice(0, RECENT_SEARCH_LIMIT);
}

export function createQueryRecentSearch(term: string): RichRecentSearch | null {
  const trimmed = term.trim();
  if (!trimmed || trimmed.length > 120) return null;
  const norm = normalizeMusicQuery(trimmed) || trimmed.toLocaleLowerCase('vi');
  return {
    key: `query:${norm}`,
    kind: 'query',
    title: trimmed,
    subtitle: 'Tìm kiếm gần đây',
    query: trimmed,
  };
}

/** Formats kind-prefixed subtitle for Spotify-style Topbar dropdown & Top Result card. */
export function formatUnifiedItemSubtitle(item: CommandPaletteItem): string {
  if (item.kind === 'artist') return 'Nghệ sĩ';
  if (item.kind === 'album') {
    return item.subtitle.includes('Góp mặt')
      ? `Album · ${item.album.artist_name} · Góp mặt`
      : `Album · ${item.album.artist_name}`;
  }
  if (item.kind === 'library') return `Thư viện · ${item.track.artist}`;
  if (item.kind === 'direct') return `Bài hát · ${item.selection.artist || 'YouTube'}`;
  return `Bài hát · ${item.track.artist || 'YouTube Music'}`;
}

/** Converts an activated unified search result into a persistent rich recent entry. */
export function toRichRecentSearch(item: CommandPaletteItem, fallbackQuery = ''): RichRecentSearch {
  const query = (item.kind === 'artist' ? item.artistName : fallbackQuery.trim() || item.title).slice(0, 120);
  if (item.kind === 'album') {
    return {
      key: item.key,
      kind: 'album',
      title: item.title,
      subtitle: formatUnifiedItemSubtitle(item),
      artwork: item.artwork ?? null,
      isYouTubeThumb: item.isYouTubeThumb,
      query,
      albumId: item.album.release_id,
    };
  }
  if (item.kind === 'artist') {
    return {
      key: item.key,
      kind: 'artist',
      title: item.title,
      subtitle: 'Nghệ sĩ',
      artwork: item.artwork ?? null,
      isYouTubeThumb: item.isYouTubeThumb,
      query: item.artistName.slice(0, 120),
    };
  }
  if (item.kind === 'direct') {
    return {
      key: item.key,
      kind: 'direct',
      title: item.title,
      subtitle: formatUnifiedItemSubtitle(item),
      artwork: item.artwork,
      isYouTubeThumb: true,
      query,
      track: stripSerializableTrack(item.queueTrack),
    };
  }
  return {
    key: item.key,
    kind: item.kind,
    title: item.title,
    subtitle: formatUnifiedItemSubtitle(item),
    artwork: item.artwork ?? null,
    isYouTubeThumb: item.isYouTubeThumb,
    query,
    track: stripSerializableTrack(item.track),
  };
}

const CURATED_TRACK_IDS: ReadonlySet<string> = (() => {
  const ids = new Set<string>();
  const addId = (raw?: string | null) => {
    if (!raw) return;
    ids.add(raw);
    const bare = raw.startsWith('yt-') ? raw.slice(3) : raw;
    const clean = resolveOfficialYouTubeId(bare);
    if (clean) {
      ids.add(clean);
      ids.add(`yt-${clean}`);
    }
  };
  for (const t of ALL_HOT_TRACKS) {
    addId(t.id);
    addId(t.youtube_id);
  }
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const t of shelf.tracks) {
      addId(t.id);
      addId(t.youtube_id);
    }
  }
  for (const album of CURATED_ALBUMS) {
    for (const t of album.tracks ?? []) {
      addId(t.provider_track_id);
    }
  }
  for (const shelf of openCatalogShelves) {
    for (const t of shelf.tracks) {
      addId(t.id);
    }
  }
  return ids;
})();

const HARD_REJECT_PATTERNS = [
  /\bkaraoke\b/i,
  /\btik\s*tok\b/i,
  /\b8d\b/i,
  /\bspee?d\s*up\b/i,
] as const;

const SOFT_DEMOTE_PATTERNS = [
  /\bremix\b/i,
  /\bcover\b/i,
] as const;

const LIVE_VARIANT_PATTERNS = [
  /[\(\[][^()[\]]*\blive\b[^()[\]]*[\)\]]/i,
  /\blive\s+(?:performance|from|at|in|session|version|video|concert|tour|stage)\b/i,
  /\s[-–—|]\s*(?:official\s+)?live\b/i,
] as const;

/** Strips redundant "<Artist> - " prefix when it duplicates the track's artist credit. */
export function stripRedundantArtistPrefix(rawTitle: string, rawArtist?: string | null): string {
  const cleaned = cleanMusicTitle(rawTitle) || rawTitle.trim();
  if (!cleaned || !rawArtist) return cleaned;
  const match = /^(.+?)\s+[-–—]\s+(.+)$/.exec(cleaned);
  if (!match) return cleaned;
  const left = match[1].trim();
  const right = match[2].trim();
  if (!left || !right) return cleaned;

  const cleanArtist = rawArtist.replace(/\s*(?:-\s*Topic|Official|VEVO)$/i, '').trim() || rawArtist;
  const normLeft = normalizeMusicQuery(left.replace(/\s*(?:-\s*Topic|Official|VEVO)$/i, '').trim() || left);
  const normArtist = normalizeMusicQuery(cleanArtist);
  if (!normLeft || !normArtist) return cleaned;

  const artistCreditNorms = new Set(
    splitArtistCredits(cleanArtist).map(normalizeMusicQuery).filter(Boolean),
  );
  const leftCredits = splitArtistCredits(left).map(normalizeMusicQuery).filter(Boolean);
  const matchesCredit =
    normLeft === normArtist
    || artistCreditNorms.has(normLeft)
    || (leftCredits.length > 0 && leftCredits.length <= 4 && leftCredits.some((credit) => artistCreditNorms.has(credit)));

  return matchesCredit ? right : cleaned;
}

export function isLiveVariantOnlineTrack(title: string, searchQuery: string): boolean {
  const normQuery = normalizeMusicQuery(searchQuery);
  if (/\blive\b/i.test(normQuery)) return false;
  return LIVE_VARIANT_PATTERNS.some((pattern) => pattern.test(title));
}

const ONLINE_SEARCH_CACHE_MAX = 100;
const ONLINE_SEARCH_CACHE_TTL_MS = 60_000;
const onlineSearchCache = new Map<string, { items: Track[]; albums: OnlineAlbumResult[]; expiresAt: number }>();

export function clearOnlineSearchCache(): void {
  onlineSearchCache.clear();
}

function getCachedOnlineSearch(rawQuery: string): { items: Track[]; albums: OnlineAlbumResult[] } | null {
  const key = normalizeMusicQuery(rawQuery) || rawQuery.trim().toLowerCase();
  if (!key) return null;
  const entry = onlineSearchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    onlineSearchCache.delete(key);
    return null;
  }
  onlineSearchCache.delete(key);
  onlineSearchCache.set(key, entry);
  return entry;
}

export function isSoftDemotedOnlineTrack(title: string, searchQuery: string): boolean {
  const normQuery = normalizeMusicQuery(searchQuery);
  const normTitle = normalizeMusicQuery(title);
  return SOFT_DEMOTE_PATTERNS.some((pattern) => !pattern.test(normQuery) && pattern.test(normTitle));
}

/** Filters hard junk from online results while demoting remix/cover variants unless requested. */
export function filterOnlineSearchResults(items: Track[], searchQuery: string): Track[] {
  const normQuery = normalizeMusicQuery(searchQuery);
  const clean: Track[] = [];
  const demoted: Track[] = [];

  for (const item of items) {
    const rawYt = item.youtube_id || (item.id.startsWith('yt-') ? item.id.slice(3) : '');
    const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
    const isCurated = CURATED_TRACK_IDS.has(item.id) || (normYt ? CURATED_TRACK_IDS.has(normYt) : false);

    if (!isCurated && !isMusicTrackCandidate({
      title: item.title,
      channel: item.artist,
      durationSec: (item.duration_ms || 0) / 1000,
    })) {
      continue;
    }
    const normTitle = normalizeMusicQuery(item.title);
    if (HARD_REJECT_PATTERNS.some((pattern) => !pattern.test(normQuery) && pattern.test(normTitle))) {
      continue;
    }
    if (!isCurated && SOFT_DEMOTE_PATTERNS.some((pattern) => !pattern.test(normQuery) && pattern.test(normTitle))) {
      demoted.push(item);
    } else {
      clean.push(item);
    }
  }
  return [...clean, ...demoted];
}

function trackDedupKey(track: Track): string {
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (rawYt && (track.provider === 'youtube' || track.youtube_id)) {
    return `yt:${resolveOfficialYouTubeId(rawYt)}`;
  }
  return `id:${track.id}`;
}

export function scoreField(words: string[], normalizedQuery: string, primary: string, secondary = ''): number {
  if (!normalizedQuery) return -1;
  const p = normalizeMusicQuery(primary);
  const s = normalizeMusicQuery(secondary);
  const combined = `${p} ${s}`.trim();
  if (!combined) return -1;

  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  const compactP = p.replace(/\s+/g, '');
  const compactS = s.replace(/\s+/g, '');
  const compactCombined = `${compactP}${compactS}`;

  const spacedMatched = words.length > 0 && words.every((w) => combined.includes(w));
  const compactMatched = compactQuery.length >= 2 && compactCombined.includes(compactQuery);
  if (!spacedMatched && !compactMatched) return -1;

  if (p === normalizedQuery) return 120;
  if (compactQuery.length >= 2 && compactP === compactQuery) return 115;
  if (p.startsWith(normalizedQuery)) return 90;
  if (compactQuery.length >= 2 && compactP.startsWith(compactQuery)) return 85;
  if (p.includes(normalizedQuery)) return 65;
  if (compactQuery.length >= 2 && compactP.includes(compactQuery)) return 60;
  if (s === normalizedQuery) return 55;
  if (compactQuery.length >= 2 && compactS === compactQuery) return 50;
  if (s.startsWith(normalizedQuery)) return 40;
  if (compactQuery.length >= 2 && compactS.startsWith(compactQuery)) return 38;
  if (s.includes(normalizedQuery)) return 30;
  if (compactQuery.length >= 2 && compactS.includes(compactQuery)) return 28;
  return 15;
}

function buildOnlineAlbumDetail(params: {
  releaseId: string;
  title: string;
  artist: string;
  coverUrl?: string | null;
  tracks: AlbumTrackItem[];
  totalTracks?: number;
  totalDurationMs?: number;
}): AlbumDetailData {
  return {
    release_id: params.releaseId,
    release_title: params.title,
    artist_name: params.artist,
    release_type: 'album',
    release_date: '',
    cover_url: params.coverUrl ?? '',
    dominant_color_hex: '#121212',
    total_tracks: params.totalTracks ?? params.tracks.length,
    total_duration_ms: params.totalDurationMs ?? 0,
    total_album_plays: 0,
    max_track_plays: 0,
    top_track_title: params.tracks[0]?.title ?? '',
    hit_concentration_ratio_pct: null,
    concentration_tier: '',
    tracks: params.tracks,
  };
}

function extractAlbumTitleFromSong(track: Track): string | null {
  const title = track.title || '';
  const patterns = [
    /(?:ALBUM|EP)\s*[“"'「『]([^”"'」』]{2,60})[”"'」』]/i,
    /\[\s*(?:ALBUM|EP)\s+([^\]]{2,60})\s*\]/i,
    /\|\s*(?:ALBUM|EP)\s+([^|\[\]()]{2,50})$/i,
  ];
  for (const pat of patterns) {
    const match = pat.exec(title);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  const albumName = track.album?.trim();
  if (albumName && !/^(?:youtube|youtube\s*music|hot\s*track|album|single)$/i.test(albumName)) {
    return albumName;
  }
  return null;
}

export interface UseUnifiedSearchOptions {
  active: boolean;
  query: string;
  albums: AlbumDetailData[];
  curatedTracks: Track[];
  libraryTracks: Track[];
  onlineTracksOverride?: Track[];
  onlineAlbumsOverride?: OnlineAlbumResult[];
  isSearchingOnlineOverride?: boolean;
  maxResults?: number;
}

/** Unified catalog + debounced YouTube search hook shared by Topbar dropdown, /search, and Command Palette. */
let unifiedSearchAuthenticated = false;
const unifiedSearchAuthListeners = new Set<() => void>();

export function setUnifiedSearchAuthenticated(isAuthenticated: boolean, notify = true): void {
  if (unifiedSearchAuthenticated === isAuthenticated) return;
  unifiedSearchAuthenticated = isAuthenticated;
  if (notify) {
    for (const listener of unifiedSearchAuthListeners) {
      listener();
    }
  }
}

function getUnifiedSearchAuthenticated(): boolean {
  return unifiedSearchAuthenticated;
}

function subscribeUnifiedSearchAuth(listener: () => void): () => void {
  unifiedSearchAuthListeners.add(listener);
  return () => {
    unifiedSearchAuthListeners.delete(listener);
  };
}

export function isUnifiedSearchOnlineAllowed(): boolean {
  return getPlaybackProfile().allowGuestOnlineSearch || unifiedSearchAuthenticated;
}

export function useUnifiedSearch({
  active,
  query,
  albums,
  curatedTracks,
  libraryTracks,
  onlineTracksOverride,
  onlineAlbumsOverride,
  isSearchingOnlineOverride,
  maxResults = 24,
}: UseUnifiedSearchOptions) {
  const searchTerm = query.trim();
  const normalizedSearch = normalizeMusicQuery(searchTerm);
  const hasOverride = onlineTracksOverride !== undefined;
  const playbackProfile = usePlaybackProfile();
  const isUserAuthenticated = useSyncExternalStore(
    subscribeUnifiedSearchAuth,
    getUnifiedSearchAuthenticated,
    getUnifiedSearchAuthenticated,
  );
  const onlineSearchAllowed = playbackProfile.allowGuestOnlineSearch || isUserAuthenticated;
  const guestOnlineRestricted = !onlineSearchAllowed;

  const [fetchedOnlineTracks, setFetchedOnlineTracks] = useState<Track[]>([]);
  const [fetchedOnlineAlbums, setFetchedOnlineAlbums] = useState<OnlineAlbumResult[]>([]);
  const [fetchingOnline, setFetchingOnline] = useState(false);
  const searchSeq = useRef(0);
  const searchController = useRef<AbortController | null>(null);

  const directYouTube = useMemo(() => {
    if (!searchTerm) return null;
    return parseYouTubeSelection(searchTerm);
  }, [searchTerm]);

  const triggerOnlineSearch = useCallback(async (rawText: string) => {
    if (hasOverride) return;
    if (!onlineSearchAllowed) {
      setFetchedOnlineTracks([]);
      setFetchedOnlineAlbums([]);
      setFetchingOnline(false);
      return;
    }
    const text = rawText.trim();
    const seq = ++searchSeq.current;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;

    if (text.length < 2) {
      setFetchedOnlineTracks([]);
      setFetchedOnlineAlbums([]);
      setFetchingOnline(false);
      return;
    }

    const cached = getCachedOnlineSearch(text);
    if (cached) {
      setFetchedOnlineTracks(filterOnlineSearchResults(cached.items, text));
      setFetchedOnlineAlbums(cached.albums);
      setFetchingOnline(false);
      return;
    }

    setFetchedOnlineTracks([]);
    setFetchedOnlineAlbums([]);
    setFetchingOnline(true);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(text)}&fallback=true`, {
        signal: controller.signal,
      });
      if (seq !== searchSeq.current) return;
      if (res.ok) {
        const data = await res.json() as { ok?: boolean; items?: Track[]; albums?: OnlineAlbumResult[] };
        if (data.ok && Array.isArray(data.items)) {
          const rawItems = data.items;
          const rawAlbums = Array.isArray(data.albums) ? data.albums : [];
          const cacheKey = normalizeMusicQuery(text) || text.toLowerCase();
          if (!onlineSearchCache.has(cacheKey) && onlineSearchCache.size >= ONLINE_SEARCH_CACHE_MAX) {
            const oldestKey = onlineSearchCache.keys().next().value;
            if (oldestKey !== undefined) onlineSearchCache.delete(oldestKey);
          }
          onlineSearchCache.delete(cacheKey);
          onlineSearchCache.set(cacheKey, {
            items: rawItems,
            albums: rawAlbums,
            expiresAt: Date.now() + ONLINE_SEARCH_CACHE_TTL_MS,
          });
          setFetchedOnlineTracks(filterOnlineSearchResults(rawItems, text));
          setFetchedOnlineAlbums(rawAlbums);
          return;
        }
      }
      setFetchedOnlineTracks([]);
      setFetchedOnlineAlbums([]);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (seq === searchSeq.current) {
        setFetchedOnlineTracks([]);
        setFetchedOnlineAlbums([]);
      }
    } finally {
      if (seq === searchSeq.current) {
        setFetchingOnline(false);
      }
    }
  }, [hasOverride, onlineSearchAllowed]);

  useEffect(() => {
    if (hasOverride) return;
    if (!onlineSearchAllowed || !active || searchTerm.length < 2) {
      searchSeq.current += 1;
      searchController.current?.abort();
      setFetchedOnlineTracks([]);
      setFetchedOnlineAlbums([]);
      setFetchingOnline(false);
      return;
    }

    const cached = getCachedOnlineSearch(searchTerm);
    if (cached) {
      searchSeq.current += 1;
      searchController.current?.abort();
      setFetchedOnlineTracks(filterOnlineSearchResults(cached.items, searchTerm));
      setFetchedOnlineAlbums(cached.albums);
      setFetchingOnline(false);
      return;
    }

    setFetchingOnline(true);
    const timer = window.setTimeout(() => {
      void triggerOnlineSearch(searchTerm);
    }, 250);

    return () => {
      window.clearTimeout(timer);
      searchController.current?.abort();
    };
  }, [active, hasOverride, onlineSearchAllowed, searchTerm, triggerOnlineSearch]);

  const onlineTracks = onlineTracksOverride ?? fetchedOnlineTracks;
  const onlineAlbums = onlineAlbumsOverride ?? fetchedOnlineAlbums;
  const isSearchingOnline = isSearchingOnlineOverride ?? fetchingOnline;

  const artistDirectory = useMemo(() => {
    const map = new Map<
      string,
      { name: string; artwork?: string; isYouTubeThumb: boolean; tracks: Track[]; seenTracks: Set<string>; albumCount: number }
    >();

    const register = (rawArtist: string, artwork?: string | null, track?: Track, isAlbum = false) => {
      const name = rawArtist.trim();
      const key = normalizeMusicQuery(name);
      if (!name || !key) return;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          name,
          artwork: artwork ?? undefined,
          isYouTubeThumb: Boolean(artwork?.includes('ytimg.com')),
          tracks: [],
          seenTracks: new Set<string>(),
          albumCount: 0,
        };
        map.set(key, entry);
      }
      if (!entry.artwork && artwork) {
        entry.artwork = artwork;
        entry.isYouTubeThumb = artwork.includes('ytimg.com');
      }
      if (isAlbum) entry.albumCount += 1;
      if (track) {
        const dedup = trackDedupKey(track);
        if (!entry.seenTracks.has(dedup)) {
          entry.seenTracks.add(dedup);
          entry.tracks.push(track);
        }
      }
    };

    for (const album of albums) {
      const playable = albumTracksToAllPlayable(album.tracks ?? [], album.cover_url);
      register(album.artist_name, album.cover_url, playable[0], true);
      for (const track of playable) register(track.artist, track.artwork_url, track);
    }
    for (const track of curatedTracks) register(track.artist, track.artwork_url, track);
    for (const track of libraryTracks) register(track.artist, track.artwork_url, track);

    return [...map.values()];
  }, [albums, curatedTracks, libraryTracks]);

  const results = useMemo<CommandPaletteItem[]>(() => {
    if (!normalizedSearch) return [];
    const words = normalizedSearch.split(' ').filter(Boolean);
    const items: CommandPaletteItem[] = [];

    if (directYouTube) {
      const cleanId = resolveOfficialYouTubeId(directYouTube.id);
      items.push({
        key: `direct:${cleanId}`,
        kind: 'direct',
        title: directYouTube.title,
        subtitle: `Liên kết YouTube trực tiếp · ${cleanId}`,
        artwork: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
        isYouTubeThumb: true,
        badge: 'Bài hát',
        score: 999,
        selection: directYouTube,
        queueTrack: {
          id: cleanId,
          youtube_id: cleanId,
          title: directYouTube.title,
          artist: directYouTube.artist || 'YouTube',
          artwork_url: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
          provider: 'youtube',
          source_url: `https://www.youtube.com/watch?v=${cleanId}`,
          streamable: false,
          analytics_allowed: false,
          duration_ms: directYouTube.duration_ms || 0,
        },
      });
    }

    const matchedArtists: CommandPaletteItem[] = [];
    for (const artist of artistDirectory) {
      const score = scoreField(words, normalizedSearch, artist.name);
      if (score < 0) continue;
      const countParts: string[] = [];
      if (artist.albumCount > 0) countParts.push(`${artist.albumCount} album`);
      if (artist.tracks.length > 0) countParts.push(`${artist.tracks.length} bài hát`);
      matchedArtists.push({
        key: `artist:${normalizeMusicQuery(artist.name)}`,
        kind: 'artist',
        title: artist.name,
        subtitle: countParts.join(' · ') || 'Nghệ sĩ',
        artwork: artist.artwork,
        isYouTubeThumb: artist.isYouTubeThumb,
        badge: 'Nghệ sĩ',
        score: score + 8,
        artistName: artist.name,
        tracks: artist.tracks,
      });
    }
    const resultCap = Math.max(12, maxResults);
    const artistCap = resultCap > 24 ? 8 : 3;
    const albumCap = resultCap > 24 ? 16 : 4;
    const songCap = resultCap > 24 ? resultCap : 18;

    matchedArtists.sort((a, b) => b.score - a.score);
    items.push(...matchedArtists.slice(0, artistCap));

    const matchedAlbums: CommandPaletteItem[] = [];
    const matchedAlbumKeys = new Set<string>();
    for (const album of albums) {
      const titleScore = scoreField(words, normalizedSearch, album.release_title, album.artist_name);
      let bestTrackScore = -1;
      for (const albumTrack of album.tracks ?? []) {
        const tScore = scoreField(words, normalizedSearch, albumTrack.title, albumTrack.artist);
        if (tScore > bestTrackScore) bestTrackScore = tScore;
      }
      const isFeaturedMatch = titleScore < 0 && bestTrackScore >= 0;
      const albumScore = titleScore >= 0
        ? titleScore + 28
        : isFeaturedMatch
          ? Math.max(12, Math.min(46, Math.round(bestTrackScore * 0.55)))
          : -1;
      if (albumScore < 0) continue;

      const albumNormKey = normalizeMusicQuery(album.release_title);
      if (albumNormKey) matchedAlbumKeys.add(albumNormKey);

      const typeLabel = album.release_type === 'ep' ? 'EP' : album.release_type === 'single' ? 'Single' : 'Album';
      const count = album.swmusic_tracks_count ?? album.total_tracks;
      matchedAlbums.push({
        key: `album:${album.release_id}`,
        kind: 'album',
        title: album.release_title,
        subtitle: `${album.artist_name}${isFeaturedMatch ? ' · Góp mặt' : ''} · ${typeLabel}${count ? ` · ${count} bài` : ''}`,
        artwork: album.cover_url,
        isYouTubeThumb: Boolean(album.cover_url?.includes('ytimg.com')),
        badge: 'Album',
        score: albumScore,
        album,
      });
    }

    for (const olAlbum of onlineAlbums) {
      const albumNormKey = normalizeMusicQuery(olAlbum.title);
      if (albumNormKey && matchedAlbumKeys.has(albumNormKey)) continue;
      if (albumNormKey) matchedAlbumKeys.add(albumNormKey);

      const olScore = scoreField(words, normalizedSearch, olAlbum.title, olAlbum.artist);
      const syntheticAlbum = buildOnlineAlbumDetail({
        releaseId: `yt-pl-${olAlbum.id}`,
        title: olAlbum.title,
        artist: olAlbum.artist,
        coverUrl: olAlbum.artwork_url,
        tracks: [],
        totalTracks: olAlbum.track_count ?? 0,
      });
      matchedAlbums.push({
        key: `album:yt-pl:${olAlbum.id}`,
        kind: 'album',
        title: olAlbum.title,
        subtitle: `${olAlbum.artist} · YouTube Playlist${olAlbum.track_count ? ` · ${olAlbum.track_count} bài` : ''}`,
        artwork: olAlbum.artwork_url ?? undefined,
        isYouTubeThumb: Boolean(olAlbum.artwork_url?.includes('ytimg.com')),
        badge: 'Album',
        score: olScore >= 0 ? olScore + 4 : 24,
        album: syntheticAlbum,
        youtubePlaylist: { id: olAlbum.id, watchUrl: olAlbum.source_url },
      });
    }

    // Synthesize albums explicitly mentioned in returned song titles (e.g. ALBUM "DADOI") or album metadata
    const synthAlbumGroups = new Map<string, { title: string; artist: string; artwork?: string; tracks: Track[] }>();
    for (const track of onlineTracks) {
      const extracted = extractAlbumTitleFromSong(track);
      if (!extracted) continue;
      const normAlbum = normalizeMusicQuery(extracted);
      if (!normAlbum || matchedAlbumKeys.has(normAlbum)) continue;
      let group = synthAlbumGroups.get(normAlbum);
      if (!group) {
        group = {
          title: extracted,
          artist: track.artist || 'YouTube Music',
          artwork: track.artwork_url ?? undefined,
          tracks: [],
        };
        synthAlbumGroups.set(normAlbum, group);
      }
      group.tracks.push(track);
    }

    for (const [normAlbum, group] of synthAlbumGroups) {
      if (matchedAlbumKeys.has(normAlbum)) continue;
      matchedAlbumKeys.add(normAlbum);
      const titleScore = scoreField(words, normalizedSearch, group.title, group.artist);
      let bestTrackScore = -1;
      for (const gt of group.tracks) {
        const s = scoreField(words, normalizedSearch, gt.title, gt.artist);
        if (s > bestTrackScore) bestTrackScore = s;
      }
      const slug = normAlbum.replace(/\s+/g, '-');
      const albumTracks: AlbumTrackItem[] = group.tracks
        .map((t, idx) => {
          const ytId = t.youtube_id || (t.id.startsWith('yt-') ? t.id.slice(3) : '');
          if (!ytId) return null;
          return {
            release_track_id: `yt-synth-${slug}-${idx + 1}`,
            disc_number: 1,
            track_number: idx + 1,
            recording_id: ytId,
            title: cleanMusicTitle(t.title),
            artist: t.artist || group.artist,
            duration_ms: t.duration_ms || 0,
            play_count: 0,
            provider: 'youtube' as const,
            provider_track_id: ytId,
            source_page_url: t.source_url || `https://www.youtube.com/watch?v=${ytId}`,
            stream_url: null,
            license_type: t.license_type ?? null,
            license_url: t.license_url ?? null,
            attribution_text: t.attribution_text ?? null,
            analytics_allowed: false,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const synthAlbum = buildOnlineAlbumDetail({
        releaseId: `yt-album-${slug}`,
        title: group.title,
        artist: group.artist,
        coverUrl: group.artwork,
        tracks: albumTracks,
        totalTracks: group.tracks.length,
        totalDurationMs: group.tracks.reduce((sum, t) => sum + (t.duration_ms || 0), 0),
      });
      matchedAlbums.push({
        key: `album:yt-synth:${slug}`,
        kind: 'album',
        title: group.title,
        subtitle: `${group.artist} · Album${group.tracks.length > 1 ? ` · ${group.tracks.length} bài` : ''}`,
        artwork: group.artwork,
        isYouTubeThumb: true,
        badge: 'Album',
        score: titleScore >= 0 ? titleScore + 4 : Math.max(16, Math.round(Math.max(10, bestTrackScore) * 0.7)),
        album: synthAlbum,
      });
    }

    matchedAlbums.sort((a, b) => b.score - a.score);
    items.push(...matchedAlbums.slice(0, albumCap));

    const seenTracks = new Set<string>();
    const matchedSongs: CommandPaletteItem[] = [];

    for (const track of libraryTracks) {
      const score = scoreField(words, normalizedSearch, track.title, `${track.artist} ${track.album ?? ''}`);
      if (score < 0) continue;
      const dedup = trackDedupKey(track);
      if (seenTracks.has(dedup)) continue;
      seenTracks.add(dedup);
      matchedSongs.push({
        key: `lib:${track.id}`,
        kind: 'library',
        title: stripRedundantArtistPrefix(track.title, track.artist),
        subtitle: track.artist,
        artwork: track.artwork_url,
        isYouTubeThumb: false,
        badge: 'Thư viện',
        score: score + 5,
        track,
        queueTrack: track,
      });
    }

    for (const track of curatedTracks) {
      const score = scoreField(words, normalizedSearch, track.title, `${track.artist} ${track.album ?? ''}`);
      if (score < 0) continue;
      const dedup = trackDedupKey(track);
      if (seenTracks.has(dedup)) continue;
      seenTracks.add(dedup);
      matchedSongs.push({
        key: `curated:${dedup}`,
        kind: 'track',
        title: stripRedundantArtistPrefix(track.title, track.artist),
        subtitle: track.artist,
        artwork: track.artwork_url,
        isYouTubeThumb: Boolean(track.provider === 'youtube' || track.youtube_id),
        badge: 'Bài hát',
        score: score + 4,
        track,
        queueTrack: track,
      });
    }

    for (const track of onlineTracks) {
      const dedup = trackDedupKey(track);
      if (seenTracks.has(dedup)) continue;
      seenTracks.add(dedup);
      const textScore = scoreField(words, normalizedSearch, track.title, track.artist);
      const baseScore = textScore > 0 ? textScore : 10;
      const demoted = isSoftDemotedOnlineTrack(track.title, searchTerm);
      const livePenalty = isLiveVariantOnlineTrack(track.title, searchTerm) ? 18 : 0;
      matchedSongs.push({
        key: `online:${dedup}`,
        kind: 'track',
        title: stripRedundantArtistPrefix(track.title, track.artist),
        subtitle: track.artist || 'YouTube Music',
        artwork: track.artwork_url,
        isYouTubeThumb: true,
        badge: 'Bài hát',
        score: demoted ? -50 + Math.min(10, baseScore * 0.05) : baseScore - livePenalty,
        track,
        queueTrack: track,
      });
    }

    matchedSongs.sort((a, b) => b.score - a.score);
    items.push(...matchedSongs.slice(0, songCap));

    const kindRank: Record<CommandPaletteItem['kind'], number> = {
      direct: 0,
      artist: 1,
      album: 2,
      library: 3,
      track: 4,
    };

    return items.sort((a, b) => b.score - a.score || kindRank[a.kind] - kindRank[b.kind]).slice(0, resultCap);
  }, [albums, artistDirectory, curatedTracks, directYouTube, libraryTracks, maxResults, normalizedSearch, onlineAlbums, onlineTracks, searchTerm]);

  return {
    searchTerm,
    normalizedSearch,
    results,
    isSearchingOnline,
    guestOnlineRestricted,
    triggerOnlineSearch,
  };
}

export interface UnifiedSearchActionHandlers {
  searchTerm: string;
  onClose: () => void;
  onSelectArtist: (artistName: string) => void;
  onPlayTrack: (track: Track, context: PlaybackContext, queue?: Track[]) => void;
  playableQueue?: Track[];
  onPlayYouTube: (selection: YouTubeSelection) => void;
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  onOpenAlbum: (albumId: string) => void;
  onCommitSearch?: (term: string, item?: CommandPaletteItem) => void;
}

/** Shared item execution helper across Topbar dropdown, /search page, and Command Palette. */
export function activateUnifiedSearchItem(
  item: CommandPaletteItem,
  playImmediately: boolean,
  handlers: UnifiedSearchActionHandlers
) {
  const { searchTerm, onClose, onSelectArtist, onPlayTrack, playableQueue, onPlayYouTube, onPlayAlbum, onOpenAlbum, onCommitSearch } = handlers;
  const finish = () => {
    onCommitSearch?.(searchTerm, item);
    onClose();
  };

  if (item.kind === 'direct') {
    onPlayYouTube(item.selection);
    finish();
    return;
  }

  if (item.kind === 'album') {
    if (item.youtubePlaylist) {
      if (playImmediately || item.album.release_id.startsWith('yt-')) {
        onPlayYouTube({
          id: item.youtubePlaylist.id,
          title: item.title,
          artist: item.album.artist_name,
          artwork_url: item.artwork ?? null,
          playlist: item.youtubePlaylist,
          queueName: item.title,
          replaceQueue: true,
        });
        finish();
        return;
      }
    }
    if (playImmediately || item.album.release_id.startsWith('yt-')) {
      const playable = albumTracksToAllPlayable(item.album.tracks ?? [], item.album.cover_url);
      if (playable.length > 0 && onPlayAlbum) {
        onPlayAlbum(item.album, playable);
        finish();
        return;
      }
      if (item.album.release_id.startsWith('yt-')) {
        onSelectArtist(item.title);
        finish();
        return;
      }
    }
    onOpenAlbum(item.album.release_id);
    finish();
    return;
  }

  if (item.kind === 'artist') {
    if (playImmediately && item.tracks.length > 0) {
      const first = item.tracks[0];
      if (first.provider === 'youtube' || first.youtube_id) {
        const queue = item.tracks.map(youtubeTrackSelection).filter((v): v is NonNullable<typeof v> => v !== null);
        if (queue.length > 0) {
          onPlayYouTube({ ...queue[0], queue, queueName: item.artistName, replaceQueue: true });
          finish();
          return;
        }
      }
      const artistAudioQueue = item.tracks.filter((t) => t.provider !== 'youtube' && !t.youtube_id);
      onPlayTrack(first, { context_type: 'search_results' }, artistAudioQueue.length ? artistAudioQueue : playableQueue);
      finish();
      return;
    }
    onSelectArtist(item.artistName);
    return;
  }

  if (item.track.provider === 'youtube' || item.track.youtube_id) {
    const video = youtubeTrackSelection(item.track);
    if (video) {
      onPlayYouTube({ ...video, queue: [video] });
      finish();
      return;
    }
  }
  onPlayTrack(item.track, { context_type: 'search_results' }, playableQueue?.length ? playableQueue : [item.track]);
  finish();
}
