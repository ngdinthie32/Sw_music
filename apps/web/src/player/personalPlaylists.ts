import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { youtubeWatchUrl } from './trackSources';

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
}

export interface UserPlaylist {
  id: string;
  name: string;
  videos: PlaylistVideoItem[];
}

export const PERSONAL_PLAYLISTS_STORAGE_KEY = 'swmusic.youtube-playlists.v1';
export const PERSONAL_PLAYLIST_SELECTION_KEY = 'swmusic.youtube-playlists.selection';
export const PERSONAL_PLAYLISTS_EVENT = 'swmusic:personal-playlists-changed';

const SUPPORTED_CATALOG_PROVIDERS = new Set(['incompetech', 'audius', 'jamendo']);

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

export function readPersonalPlaylists(): UserPlaylist[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(PERSONAL_PLAYLISTS_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];

    return stored.flatMap((entry: unknown) => {
      if (typeof entry !== 'object' || !entry) return [];
      const { id, name, videos } = entry as Partial<UserPlaylist>;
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
        }];
      });
      return [{ id, name, videos: validVideos }];
    });
  } catch {
    return [];
  }
}

export function savePersonalPlaylists(playlists: UserPlaylist[]): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(PERSONAL_PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists));
    window.dispatchEvent(new CustomEvent(PERSONAL_PLAYLISTS_EVENT, { detail: playlists }));
    return true;
  } catch {
    return false;
  }
}

export interface AddToPlaylistResult {
  ok: boolean;
  status: 'added' | 'duplicate' | 'not_found' | 'unsupported' | 'error';
  playlist?: UserPlaylist;
}

export function addTrackToPersonalPlaylist(playlistId: string, track: Track): AddToPlaylistResult {
  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const current = readPersonalPlaylists();
  const target = current.find((p) => p.id === playlistId);
  if (!target) return { ok: false, status: 'not_found' };

  const itemKey = canonicalItemKey(item);
  if (target.videos.some((v) => canonicalItemKey(v) === itemKey)) {
    return { ok: false, status: 'duplicate', playlist: target };
  }

  target.videos.push(item);
  if (!savePersonalPlaylists(current)) {
    return { ok: false, status: 'error' };
  }
  return { ok: true, status: 'added', playlist: target };
}

function nextPlaylistId(existing: readonly UserPlaylist[]): string {
  const baseId = `pl_${Date.now()}`;
  if (!existing.some((p) => p.id === baseId)) return baseId;
  return `${baseId}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createPersonalPlaylist(name: string): UserPlaylist | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const current = readPersonalPlaylists();
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    videos: [],
  };
  current.push(newPl);
  return savePersonalPlaylists(current) ? newPl : null;
}

export interface CreatePlaylistWithTrackResult {
  ok: boolean;
  status: 'created' | 'invalid_name' | 'unsupported' | 'error';
  playlist?: UserPlaylist;
}

export function createPersonalPlaylistWithTrack(name: string, track: Track): CreatePlaylistWithTrackResult {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, status: 'invalid_name' };
  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const current = readPersonalPlaylists();
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    videos: [item],
  };
  current.push(newPl);
  if (!savePersonalPlaylists(current)) {
    return { ok: false, status: 'error' };
  }
  return { ok: true, status: 'created', playlist: newPl };
}

export function subscribePersonalPlaylists(onChange: (playlists: UserPlaylist[]) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const onStorage = (event: StorageEvent) => {
    if (event.key === PERSONAL_PLAYLISTS_STORAGE_KEY || event.key === null) {
      onChange(readPersonalPlaylists());
    }
  };
  const onLocalUpdate = () => {
    onChange(readPersonalPlaylists());
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
  };
}
