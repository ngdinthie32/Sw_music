import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { cleanMusicTitle, youtubeWatchUrl } from './trackSources';

export interface PlaylistVideoItem {
  id: string;
  label?: string;
  title?: string;
  artist?: string;
  artwork_url?: string;
  provider?: string;
  youtube_id?: string;
  duration_ms?: number;
  source_url?: string;
  stream_url?: string;
  license_type?: string;
  license_url?: string;
  attribution_text?: string;
  analytics_allowed?: boolean;
  added_at?: number;
}

export interface UserPlaylist {
  id: string;
  name: string;
  description?: string;
  videos: PlaylistVideoItem[];
}

export const PERSONAL_PLAYLISTS_STORAGE_KEY = 'swmusic.youtube-playlists.v1';
export const PERSONAL_PLAYLIST_SELECTION_KEY = 'swmusic.youtube-playlists.selection';
export const PERSONAL_PLAYLISTS_EVENT = 'swmusic:personal-playlists-changed';

const SUPPORTED_CATALOG_PROVIDERS = new Set(['incompetech', 'audius', 'jamendo']);

function normalizeUserId(userId: string | null | undefined): string | null {
  if (typeof userId !== 'string') return null;
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getPersonalPlaylistsStorageKey(userId: string | null | undefined): string | null {
  const normalized = normalizeUserId(userId);
  return normalized ? `${PERSONAL_PLAYLISTS_STORAGE_KEY}.${normalized}` : null;
}

export function getPersonalPlaylistSelectionKey(userId: string | null | undefined): string | null {
  const normalized = normalizeUserId(userId);
  return normalized ? `${PERSONAL_PLAYLIST_SELECTION_KEY}.${normalized}` : null;
}

function getYouTubeIdFromTrack(track: Track): string | null {
  if (track.id.startsWith('local:') || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile))) {
    return null;
  }
  const raw = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : '')
    || (track.provider === 'youtube' ? track.id : '');
  if (!raw) return null;
  const resolved = resolveOfficialYouTubeId(raw);
  return youtubeWatchUrl(resolved) ? resolved : null;
}

function canonicalItemKey(item: Pick<PlaylistVideoItem, 'id' | 'provider' | 'youtube_id'>): string {
  const ytCandidate = item.youtube_id || (youtubeWatchUrl(item.id) ? item.id : '');
  if (ytCandidate && (!item.provider || item.provider === 'youtube')) {
    return `yt:${resolveOfficialYouTubeId(ytCandidate)}`;
  }
  return `id:${item.id}`;
}

export function playlistItemToTrack(video: PlaylistVideoItem, playlistName: string): Track {
  if (video.provider && video.provider !== 'youtube' && video.stream_url) {
    return {
      id: video.id,
      title: video.title || video.label || 'Bài hát',
      artist: video.artist || 'SW Music',
      album: playlistName,
      artwork_url: video.artwork_url ?? null,
      provider: video.provider as Track['provider'],
      source_url: video.source_url ?? '',
      stream_url: video.stream_url,
      streamable: true,
      license_type: video.license_type,
      license_url: video.license_url,
      attribution_text: video.attribution_text,
      analytics_allowed: video.analytics_allowed === true,
      duration_ms: video.duration_ms || 210000,
    };
  }
  return {
    id: `yt-${video.id}`,
    title: video.title || video.label || 'Bài hát',
    artist: video.artist || 'YouTube',
    album: playlistName,
    artwork_url: video.artwork_url || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
    provider: 'youtube',
    youtube_id: video.id,
    source_url: `https://www.youtube.com/watch?v=${video.id}`,
    streamable: true,
    analytics_allowed: false,
    duration_ms: video.duration_ms || 210000,
  };
}

export function trackToPlaylistItem(track: Track): PlaylistVideoItem | null {
  if (track.id.startsWith('local:') || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile))) {
    return null;
  }

  const ytId = getYouTubeIdFromTrack(track);
  if (ytId) {
    return {
      id: ytId,
      label: track.title,
      title: track.title,
      artist: track.artist,
      artwork_url: track.artwork_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      provider: 'youtube',
      youtube_id: ytId,
      duration_ms: track.duration_ms || 210000,
    };
  }

  if (track.provider && SUPPORTED_CATALOG_PROVIDERS.has(track.provider) && track.stream_url) {
    return {
      id: track.id,
      label: track.title,
      title: track.title,
      artist: track.artist,
      artwork_url: track.artwork_url ?? undefined,
      provider: track.provider,
      duration_ms: track.duration_ms || 210000,
      source_url: track.source_url,
      stream_url: track.stream_url,
      license_type: track.license_type,
      license_url: track.license_url,
      attribution_text: track.attribution_text,
      analytics_allowed: track.analytics_allowed === true,
    };
  }

  return null;
}

export function isTrackSupportedInPersonalPlaylist(track: Track): boolean {
  return trackToPlaylistItem(track) !== null;
}

export function isTrackInPersonalPlaylist(playlist: UserPlaylist, track: Track): boolean {
  const candidate = trackToPlaylistItem(track);
  if (!candidate) return false;
  const key = canonicalItemKey(candidate);
  return playlist.videos.some((video) => canonicalItemKey(video) === key);
}

export function readPersonalPlaylists(userId: string | null | undefined): UserPlaylist[] {
  const storageKey = getPersonalPlaylistsStorageKey(userId);
  if (!storageKey || typeof window === 'undefined' || !window.localStorage) return [];

  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(stored)) return [];

    return stored.flatMap((entry: unknown) => {
      if (typeof entry !== 'object' || !entry) return [];
      const { id, name, description, videos } = entry as Partial<UserPlaylist>;
      if (typeof id !== 'string' || typeof name !== 'string' || !name.trim() || !Array.isArray(videos)) return [];

      const seen = new Set<string>();
      const validVideos = videos.flatMap((video): PlaylistVideoItem[] => {
        if (typeof video?.id !== 'string') return [];
        const isYouTube = Boolean(youtubeWatchUrl(video.id));
        const isCatalog = typeof video.provider === 'string'
          && SUPPORTED_CATALOG_PROVIDERS.has(video.provider)
          && typeof video.stream_url === 'string'
          && video.stream_url.length > 0;
        if (!isYouTube && !isCatalog) return [];

        const dedupKey = canonicalItemKey(video);
        if (seen.has(dedupKey)) return [];
        seen.add(dedupKey);

        if (isYouTube) {
          return [{
            id: video.id,
            label: typeof video.label === 'string' ? video.label : undefined,
            title: typeof video.title === 'string' ? video.title : (typeof video.label === 'string' ? video.label : undefined),
            artist: typeof video.artist === 'string' ? video.artist : undefined,
            artwork_url: typeof video.artwork_url === 'string' ? video.artwork_url : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
            provider: typeof video.provider === 'string' ? video.provider : 'youtube',
            youtube_id: typeof video.youtube_id === 'string' ? video.youtube_id : video.id,
            duration_ms: typeof video.duration_ms === 'number' ? video.duration_ms : 210000,
            ...(typeof video.added_at === 'number' ? { added_at: video.added_at } : {}),
          }];
        }

        return [{
          id: video.id,
          label: typeof video.label === 'string' ? video.label : undefined,
          title: typeof video.title === 'string' ? video.title : (typeof video.label === 'string' ? video.label : undefined),
          artist: typeof video.artist === 'string' ? video.artist : undefined,
          artwork_url: typeof video.artwork_url === 'string' ? video.artwork_url : undefined,
          provider: video.provider,
          duration_ms: typeof video.duration_ms === 'number' ? video.duration_ms : 210000,
          source_url: typeof video.source_url === 'string' ? video.source_url : undefined,
          stream_url: video.stream_url,
          license_type: typeof video.license_type === 'string' ? video.license_type : undefined,
          license_url: typeof video.license_url === 'string' ? video.license_url : undefined,
          attribution_text: typeof video.attribution_text === 'string' ? video.attribution_text : undefined,
          analytics_allowed: video.analytics_allowed === true,
          ...(typeof video.added_at === 'number' ? { added_at: video.added_at } : {}),
        }];
      });

      const trimmedDesc = typeof description === 'string' ? description.trim() : '';
      return [{
        id,
        name: name.trim(),
        ...(trimmedDesc ? { description: trimmedDesc } : {}),
        videos: validVideos,
      }];
    });
  } catch {
    return [];
  }
}

export function savePersonalPlaylists(userId: string | null | undefined, playlists: UserPlaylist[]): boolean {
  const normalizedUserId = normalizeUserId(userId);
  const storageKey = getPersonalPlaylistsStorageKey(normalizedUserId);
  if (!normalizedUserId || !storageKey || typeof window === 'undefined' || !window.localStorage) {
    return false;
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(playlists));
    window.dispatchEvent(
      new CustomEvent(PERSONAL_PLAYLISTS_EVENT, {
        detail: { userId: normalizedUserId, playlists },
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export interface AddToPlaylistResult {
  ok: boolean;
  status: 'added' | 'duplicate' | 'not_found' | 'unsupported' | 'unauthenticated' | 'error';
  playlist?: UserPlaylist;
}

export function addTrackToPersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
  track: Track,
): AddToPlaylistResult {
  if (!normalizeUserId(userId)) {
    return { ok: false, status: 'unauthenticated' };
  }

  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const current = readPersonalPlaylists(userId);
  const target = current.find((p) => p.id === playlistId);
  if (!target) return { ok: false, status: 'not_found' };

  const itemKey = canonicalItemKey(item);
  if (target.videos.some((v) => canonicalItemKey(v) === itemKey)) {
    return { ok: false, status: 'duplicate', playlist: target };
  }

  target.videos.push({ ...item, added_at: Date.now() });
  if (!savePersonalPlaylists(userId, current)) {
    return { ok: false, status: 'error' };
  }
  return { ok: true, status: 'added', playlist: target };
}

function nextPlaylistId(existing: readonly UserPlaylist[]): string {
  const baseId = `pl_${Date.now()}`;
  if (!existing.some((p) => p.id === baseId)) return baseId;
  return `${baseId}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createPersonalPlaylist(
  userId: string | null | undefined,
  name: string,
  description?: string,
): UserPlaylist | null {
  if (!normalizeUserId(userId)) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;

  const trimmedDesc = typeof description === 'string' ? description.trim() : '';
  const current = readPersonalPlaylists(userId);
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: [],
  };
  current.push(newPl);
  return savePersonalPlaylists(userId, current) ? newPl : null;
}

export interface CreatePlaylistWithTrackResult {
  ok: boolean;
  status: 'created' | 'invalid_name' | 'unsupported' | 'unauthenticated' | 'error';
  playlist?: UserPlaylist;
}

export function createPersonalPlaylistWithTrack(
  userId: string | null | undefined,
  name: string,
  track: Track,
  description?: string,
): CreatePlaylistWithTrackResult {
  if (!normalizeUserId(userId)) {
    return { ok: false, status: 'unauthenticated' };
  }

  const trimmed = name.trim();
  if (!trimmed) return { ok: false, status: 'invalid_name' };

  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const trimmedDesc = typeof description === 'string' ? description.trim() : '';
  const current = readPersonalPlaylists(userId);
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: [item],
  };
  current.push(newPl);
  if (!savePersonalPlaylists(userId, current)) {
    return { ok: false, status: 'error' };
  }
  return { ok: true, status: 'created', playlist: newPl };
}

export function createInstantPersonalPlaylist(
  userId: string | null | undefined,
  initialTrack?: Track,
): UserPlaylist | null {
  if (!normalizeUserId(userId)) return null;
  const current = readPersonalPlaylists(userId);

  if (initialTrack) {
    const item = trackToPlaylistItem(initialTrack);
    if (!item) return null;
    const rawName = cleanMusicTitle(initialTrack.title) || initialTrack.title.trim() || 'Danh sách phát mới';
    const newPl: UserPlaylist = {
      id: nextPlaylistId(current),
      name: rawName,
      videos: [item],
    };
    current.push(newPl);
    return savePersonalPlaylists(userId, current) ? newPl : null;
  }

  const usedNumbers = new Set<number>();
  for (const pl of current) {
    const match = /^Danh sách phát của tôi #(\d+)$/i.exec(pl.name.trim());
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(n) && n > 0) usedNumbers.add(n);
    }
  }
  let nextNum = 1;
  while (usedNumbers.has(nextNum)) nextNum += 1;

  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: `Danh sách phát của tôi #${nextNum}`,
    videos: [],
  };
  current.push(newPl);
  return savePersonalPlaylists(userId, current) ? newPl : null;
}

export function updatePersonalPlaylistDetails(
  userId: string | null | undefined,
  playlistId: string,
  details: { name: string; description?: string },
): boolean {
  return renamePersonalPlaylist(userId, playlistId, details.name, details.description);
}

export function renamePersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
  name: string,
  description?: string,
): boolean {
  if (!normalizeUserId(userId)) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;

  const current = readPersonalPlaylists(userId);
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;

  target.name = trimmed;
  if (description !== undefined) {
    const trimmedDesc = description.trim();
    if (trimmedDesc) {
      target.description = trimmedDesc;
    } else {
      delete target.description;
    }
  }
  return savePersonalPlaylists(userId, current);
}

export function deletePersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
): boolean {
  if (!normalizeUserId(userId)) return false;
  const current = readPersonalPlaylists(userId);
  const next = current.filter((p) => p.id !== playlistId);
  if (next.length === current.length) return false;
  return savePersonalPlaylists(userId, next);
}

export function restorePersonalPlaylist(
  userId: string | null | undefined,
  playlist: UserPlaylist,
  index?: number,
): UserPlaylist | null {
  if (!normalizeUserId(userId)) return null;
  const trimmedName = playlist.name.trim();
  if (!trimmedName || !playlist.id) return null;

  const current = readPersonalPlaylists(userId);
  const existing = current.find((p) => p.id === playlist.id);
  if (existing) return existing;

  const trimmedDesc = typeof playlist.description === 'string' ? playlist.description.trim() : '';
  const restored: UserPlaylist = {
    id: playlist.id,
    name: trimmedName,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: playlist.videos.map((v) => ({ ...v })),
  };

  if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= current.length) {
    current.splice(index, 0, restored);
  } else {
    current.push(restored);
  }
  return savePersonalPlaylists(userId, current) ? restored : null;
}

export function reorderPersonalPlaylistTracks(
  userId: string | null | undefined,
  playlistId: string,
  fromIndex: number,
  toIndex: number,
): boolean {
  if (!normalizeUserId(userId)) return false;
  const current = readPersonalPlaylists(userId);
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;

  const len = target.videos.length;
  if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len || fromIndex === toIndex) {
    return false;
  }

  const nextVideos = [...target.videos];
  const [moved] = nextVideos.splice(fromIndex, 1);
  if (!moved) return false;
  nextVideos.splice(toIndex, 0, moved);
  target.videos = nextVideos;
  return savePersonalPlaylists(userId, current);
}

export function removeTrackFromPersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
  videoId: string,
): boolean {
  if (!normalizeUserId(userId)) return false;
  const current = readPersonalPlaylists(userId);
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;

  const nextVideos = target.videos.filter((video) => video.id !== videoId);
  if (nextVideos.length === target.videos.length) return false;
  target.videos = nextVideos;
  return savePersonalPlaylists(userId, current);
}

export function subscribePersonalPlaylists(
  userId: string | null | undefined,
  onChange: (playlists: UserPlaylist[]) => void,
): () => void {
  const normalizedUserId = normalizeUserId(userId);
  const storageKey = getPersonalPlaylistsStorageKey(normalizedUserId);
  if (!normalizedUserId || !storageKey || typeof window === 'undefined') return () => {};

  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) {
      onChange(readPersonalPlaylists(normalizedUserId));
    }
  };
  const onLocalUpdate = (event: Event) => {
    const detail = (event as CustomEvent<{ userId?: string } | undefined>).detail;
    if (!detail?.userId || detail.userId === normalizedUserId) {
      onChange(readPersonalPlaylists(normalizedUserId));
    }
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
  };
}
