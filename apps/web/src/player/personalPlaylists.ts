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
export const PERSONAL_PLAYLISTS_MIGRATED_KEY = 'swmusic.youtube-playlists.migrated.v1';
export const PERSONAL_PLAYLISTS_EVENT = 'swmusic:personal-playlists-changed';
export const PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT = 'swmusic:personal-playlists-sync-error';

export const MAX_PERSONAL_PLAYLISTS = 100;
export const MAX_PERSONAL_PLAYLIST_ITEMS = 500;
export const MAX_PERSONAL_PLAYLIST_NAME_LENGTH = 120;
export const MAX_PERSONAL_PLAYLIST_DESC_LENGTH = 500;
export const PERSONAL_PLAYLISTS_FOCUS_COOLDOWN_MS = 20_000;

const ACCOUNT_PLAYLISTS_API_PATH = '/api/account/playlists';
const SUPPORTED_CATALOG_PROVIDERS = new Set(['incompetech', 'audius', 'jamendo']);
const ALLOWED_ARTWORK_EXACT_HOSTS = new Set([
  'i.ytimg.com',
  'img.youtube.com',
  'upload.wikimedia.org',
  'i.scdn.co',
  'image-cdn-ak.spotifycdn.com',
  'lh3.googleusercontent.com',
  'usercontent.jamendo.com',
  'is1-ssl.mzstatic.com',
  'is2-ssl.mzstatic.com',
  'is3-ssl.mzstatic.com',
  'is4-ssl.mzstatic.com',
  'is5-ssl.mzstatic.com',
]);

const mutationRevisions = new Map<string, number>();
const syncQueues = new Map<string, Promise<void>>();
const inflightServerReads = new Map<string, Promise<UserPlaylist[] | null>>();
const lastServerSyncAt = new Map<string, number>();

function bumpMutationRevision(userId: string): number {
  const next = (mutationRevisions.get(userId) ?? 0) + 1;
  mutationRevisions.set(userId, next);
  return next;
}

function getMutationRevision(userId: string): number {
  return mutationRevisions.get(userId) ?? 0;
}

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

export function getPersonalPlaylistsMigratedKey(userId: string | null | undefined): string | null {
  const normalized = normalizeUserId(userId);
  return normalized ? `${PERSONAL_PLAYLISTS_MIGRATED_KEY}.${normalized}` : null;
}

function isPersonalPlaylistsMigrated(userId: string): boolean {
  const key = getPersonalPlaylistsMigratedKey(userId);
  if (!key || typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function setPersonalPlaylistsMigrated(userId: string, migrated: boolean): void {
  const key = getPersonalPlaylistsMigratedKey(userId);
  if (!key || typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (migrated) {
      window.localStorage.setItem(key, '1');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

function sanitizeArtworkUrlForSync(urlValue: string | undefined): string | undefined {
  if (!urlValue) return undefined;
  try {
    const parsed = new URL(urlValue.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return undefined;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      ALLOWED_ARTWORK_EXACT_HOSTS.has(host) ||
      host === 'ytimg.com' ||
      host.endsWith('.ytimg.com') ||
      host === 'ggpht.com' ||
      host.endsWith('.ggpht.com') ||
      host === 'audius.co' ||
      host.endsWith('.audius.co') ||
      host === 'jamendo.com' ||
      host.endsWith('.jamendo.com')
    ) {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function sanitizePlaylistForApi(playlist: UserPlaylist): UserPlaylist {
  const cleanName = playlist.name.trim().slice(0, MAX_PERSONAL_PLAYLIST_NAME_LENGTH);
  const cleanDesc = playlist.description?.trim().slice(0, MAX_PERSONAL_PLAYLIST_DESC_LENGTH);
  const videos = playlist.videos.slice(0, MAX_PERSONAL_PLAYLIST_ITEMS).map((video) => {
    const safeArtwork = sanitizeArtworkUrlForSync(video.artwork_url);
    const isYt = !video.provider || video.provider === 'youtube';
    if (isYt) {
      const ytId = video.youtube_id || video.id;
      return {
        id: ytId,
        provider: 'youtube',
        youtube_id: ytId,
        title: (video.title || video.label || 'Bài hát').trim().slice(0, 240),
        label: (video.label || video.title || 'Bài hát').trim().slice(0, 240),
        artist: (video.artist || 'YouTube').trim().slice(0, 240),
        ...(safeArtwork ? { artwork_url: safeArtwork } : {}),
        duration_ms: typeof video.duration_ms === 'number' && video.duration_ms > 0 ? Math.trunc(video.duration_ms) : 210000,
        ...(typeof video.added_at === 'number' ? { added_at: Math.trunc(video.added_at) } : {}),
      };
    }
    return {
      ...video,
      title: (video.title || video.label || 'Bài hát').trim().slice(0, 240),
      label: (video.label || video.title || 'Bài hát').trim().slice(0, 240),
      artist: (video.artist || 'SW Music').trim().slice(0, 240),
      artwork_url: safeArtwork,
      duration_ms: typeof video.duration_ms === 'number' && video.duration_ms > 0 ? Math.trunc(video.duration_ms) : 210000,
      ...(typeof video.added_at === 'number' ? { added_at: Math.trunc(video.added_at) } : {}),
    };
  });
  return {
    id: playlist.id,
    name: cleanName || 'Danh sách phát mới',
    ...(cleanDesc ? { description: cleanDesc } : {}),
    videos,
  };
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
    streamable: false,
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
    const safeArt = sanitizeArtworkUrlForSync(track.artwork_url ?? undefined);
    return {
      id: ytId,
      label: track.title,
      title: track.title,
      artist: track.artist,
      artwork_url: safeArt || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      provider: 'youtube',
      youtube_id: ytId,
      duration_ms: track.duration_ms || 210000,
    };
  }

  if (track.provider && SUPPORTED_CATALOG_PROVIDERS.has(track.provider) && track.stream_url) {
    const safeArt = sanitizeArtworkUrlForSync(track.artwork_url ?? undefined);
    return {
      id: track.id,
      label: track.title,
      title: track.title,
      artist: track.artist,
      artwork_url: safeArt,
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

function parsePlaylistEntries(stored: unknown): UserPlaylist[] {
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
}

export function readPersonalPlaylists(userId: string | null | undefined): UserPlaylist[] {
  const storageKey = getPersonalPlaylistsStorageKey(userId);
  if (!storageKey || typeof window === 'undefined' || !window.localStorage) return [];

  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
    return parsePlaylistEntries(stored);
  } catch {
    return [];
  }
}

function writePersonalPlaylistsCache(userId: string, playlists: UserPlaylist[], skipIfIdentical = false): boolean {
  const storageKey = getPersonalPlaylistsStorageKey(userId);
  if (!storageKey || typeof window === 'undefined' || !window.localStorage) {
    return false;
  }

  try {
    const serialized = JSON.stringify(playlists);
    if (skipIfIdentical && window.localStorage.getItem(storageKey) === serialized) {
      return true;
    }
    window.localStorage.setItem(storageKey, serialized);
    window.dispatchEvent(
      new CustomEvent(PERSONAL_PLAYLISTS_EVENT, {
        detail: { userId, playlists },
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function savePersonalPlaylists(userId: string | null | undefined, playlists: UserPlaylist[]): boolean {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return false;
  return writePersonalPlaylistsCache(normalizedUserId, playlists);
}

function emitPlaylistSyncError(userId: string, status: number, error?: string, message?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT, {
      detail: {
        userId,
        status,
        error: error ?? 'sync_failed',
        message: message ?? 'Không thể đồng bộ danh sách phát với máy chủ.',
      },
    }),
  );
}

function isHardRejectionStatus(status: number, method: 'POST' | 'PATCH' | 'DELETE'): boolean {
  if (method === 'DELETE' && status === 404) return false;
  return status === 400 || status === 401 || status === 403 || status === 404 || status === 409 || status === 413;
}

function enqueuePlaylistMutation(
  userId: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body: Record<string, unknown> | undefined,
  rollbackSnapshot: UserPlaylist[],
  expectedRevision: number,
): void {
  if (typeof fetch !== 'function') return;

  const previousTask = syncQueues.get(userId) ?? Promise.resolve();
  const nextTask = previousTask
    .catch(() => {})
    .then(async () => {
      let response: Response;
      try {
        const headers: Record<string, string> = { 'X-SWMusic-Account': userId };
        if (body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }
        response = await fetch(path, {
          method,
          credentials: 'same-origin',
          cache: 'no-store',
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      } catch {
        // Offline or unit test environment without active API server: fail-soft
        return;
      }

      if (response.ok) {
        setPersonalPlaylistsMigrated(userId, true);
        return;
      }

      if (!isHardRejectionStatus(response.status, method)) {
        return;
      }

      let errCode: string | undefined;
      let errMsg: string | undefined;
      try {
        const payload = (await response.json()) as { error?: unknown; message?: unknown } | null;
        if (typeof payload?.error === 'string') errCode = payload.error;
        if (typeof payload?.message === 'string') errMsg = payload.message;
      } catch {
        // Non-JSON error body
      }

      if (getMutationRevision(userId) === expectedRevision) {
        writePersonalPlaylistsCache(userId, rollbackSnapshot);
      } else {
        // Overlapping subsequent mutation occurred before this one failed:
        // reconcile local cache with authoritative PostgreSQL state once queued writes settle.
        void syncPersonalPlaylistsFromServer(userId, { force: true });
      }
      emitPlaylistSyncError(userId, response.status, errCode, errMsg);
    })
    .catch(() => {});

  syncQueues.set(userId, nextTask);
}

export async function flushPersonalPlaylistSync(userId: string | null | undefined): Promise<void> {
  const normalized = normalizeUserId(userId);
  if (!normalized) return;
  for (let pass = 0; pass < 3; pass++) {
    const pending = syncQueues.get(normalized);
    if (pending) {
      await pending.catch(() => {});
    }
    const inflightRead = inflightServerReads.get(normalized);
    if (inflightRead) {
      await inflightRead.catch(() => {});
    }
    if (syncQueues.get(normalized) === pending && !inflightServerReads.has(normalized)) {
      break;
    }
  }
}

export async function syncPersonalPlaylistsFromServer(
  userId: string | null | undefined,
  options?: { force?: boolean },
): Promise<UserPlaylist[] | null> {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId || typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }

  const existingRead = inflightServerReads.get(normalizedUserId);
  if (existingRead && !options?.force) return existingRead;

  let currentTask: Promise<UserPlaylist[] | null> | undefined;
  const task: Promise<UserPlaylist[] | null> = (async (): Promise<UserPlaylist[] | null> => {
    try {
      if (existingRead && options?.force) {
        await existingRead.catch(() => {});
      }
      const pendingWrites = syncQueues.get(normalizedUserId);
      if (pendingWrites) {
        await pendingWrites.catch(() => {});
      }

      const startRevision = getMutationRevision(normalizedUserId);
      const response = await fetch(ACCOUNT_PLAYLISTS_API_PATH, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-SWMusic-Account': normalizedUserId },
      });

      if (!response.ok) return null;

      const payload = (await response.json().catch(() => null)) as { playlists?: unknown } | null;
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.playlists)) {
        // Unmocked test response (e.g. `{}`) — preserve local cache cleanly
        return null;
      }

      const serverPlaylists = parsePlaylistEntries(payload.playlists);
      const localPlaylists = readPersonalPlaylists(normalizedUserId);

      // Automatic 1-time migration from localStorage when server has 0 playlists
      if (
        serverPlaylists.length === 0 &&
        localPlaylists.length > 0 &&
        !isPersonalPlaylistsMigrated(normalizedUserId)
      ) {
        const sanitizedBatch = localPlaylists
          .slice(0, MAX_PERSONAL_PLAYLISTS)
          .map(sanitizePlaylistForApi);

        const migrateRes = await fetch(ACCOUNT_PLAYLISTS_API_PATH, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            'X-SWMusic-Account': normalizedUserId,
          },
          body: JSON.stringify({ playlists: sanitizedBatch }),
        });

        if (migrateRes.ok) {
          lastServerSyncAt.set(normalizedUserId, Date.now());
          setPersonalPlaylistsMigrated(normalizedUserId, true);
          const migrateBody = (await migrateRes.json().catch(() => null)) as { playlists?: unknown } | null;
          if (migrateBody && Array.isArray(migrateBody.playlists)) {
            const migratedList = parsePlaylistEntries(migrateBody.playlists);
            if (getMutationRevision(normalizedUserId) === startRevision) {
              writePersonalPlaylistsCache(normalizedUserId, migratedList, true);
            }
            return migratedList;
          }
          return localPlaylists;
        }

        if (migrateRes.status >= 400 && migrateRes.status < 500 && migrateRes.status !== 401 && migrateRes.status !== 409) {
          // Permanent validation failure: mark flag to prevent repeated migration loops
          setPersonalPlaylistsMigrated(normalizedUserId, true);
        }
        return localPlaylists;
      }

      lastServerSyncAt.set(normalizedUserId, Date.now());
      setPersonalPlaylistsMigrated(normalizedUserId, true);
      if (getMutationRevision(normalizedUserId) === startRevision) {
        writePersonalPlaylistsCache(normalizedUserId, serverPlaylists, true);
      }
      return serverPlaylists;
    } catch {
      // Fail-soft when offline or in unit tests without backend
      return null;
    } finally {
      if (inflightServerReads.get(normalizedUserId) === currentTask) {
        inflightServerReads.delete(normalizedUserId);
      }
    }
  })();

  currentTask = task;
  inflightServerReads.set(normalizedUserId, task);
  return task;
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
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) {
    return { ok: false, status: 'unauthenticated' };
  }

  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const previous = readPersonalPlaylists(normalizedUserId);
  const current = previous.map((p) => ({ ...p, videos: [...p.videos] }));
  const target = current.find((p) => p.id === playlistId);
  if (!target) return { ok: false, status: 'not_found' };

  const itemKey = canonicalItemKey(item);
  if (target.videos.some((v) => canonicalItemKey(v) === itemKey)) {
    return { ok: false, status: 'duplicate', playlist: target };
  }

  if (target.videos.length >= MAX_PERSONAL_PLAYLIST_ITEMS) {
    return { ok: false, status: 'error' };
  }

  target.videos.push({ ...item, added_at: Date.now() });
  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) {
    return { ok: false, status: 'error' };
  }

  const syncedPl = sanitizePlaylistForApi(target);
  enqueuePlaylistMutation(
    normalizedUserId,
    'PATCH',
    `${ACCOUNT_PLAYLISTS_API_PATH}/${encodeURIComponent(playlistId)}`,
    { videos: syncedPl.videos },
    previous,
    revision,
  );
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
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_PERSONAL_PLAYLIST_NAME_LENGTH) return null;

  const trimmedDesc = typeof description === 'string' ? description.trim() : '';
  if (trimmedDesc.length > MAX_PERSONAL_PLAYLIST_DESC_LENGTH) return null;

  const previous = readPersonalPlaylists(normalizedUserId);
  if (previous.length >= MAX_PERSONAL_PLAYLISTS) return null;

  const current = [...previous];
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: [],
  };
  current.push(newPl);
  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return null;

  const syncedPl = sanitizePlaylistForApi(newPl);
  enqueuePlaylistMutation(
    normalizedUserId,
    'POST',
    ACCOUNT_PLAYLISTS_API_PATH,
    {
      id: syncedPl.id,
      name: syncedPl.name,
      ...(syncedPl.description ? { description: syncedPl.description } : {}),
      videos: syncedPl.videos,
    },
    previous,
    revision,
  );
  return newPl;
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
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) {
    return { ok: false, status: 'unauthenticated' };
  }

  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_PERSONAL_PLAYLIST_NAME_LENGTH) {
    return { ok: false, status: 'invalid_name' };
  }

  const trimmedDesc = typeof description === 'string' ? description.trim() : '';
  if (trimmedDesc.length > MAX_PERSONAL_PLAYLIST_DESC_LENGTH) {
    return { ok: false, status: 'error' };
  }

  const item = trackToPlaylistItem(track);
  if (!item) return { ok: false, status: 'unsupported' };

  const previous = readPersonalPlaylists(normalizedUserId);
  if (previous.length >= MAX_PERSONAL_PLAYLISTS) {
    return { ok: false, status: 'error' };
  }

  const current = [...previous];
  const newPl: UserPlaylist = {
    id: nextPlaylistId(current),
    name: trimmed,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: [{ ...item, added_at: Date.now() }],
  };
  current.push(newPl);
  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) {
    return { ok: false, status: 'error' };
  }

  const syncedPl = sanitizePlaylistForApi(newPl);
  enqueuePlaylistMutation(
    normalizedUserId,
    'POST',
    ACCOUNT_PLAYLISTS_API_PATH,
    {
      id: syncedPl.id,
      name: syncedPl.name,
      ...(syncedPl.description ? { description: syncedPl.description } : {}),
      videos: syncedPl.videos,
    },
    previous,
    revision,
  );
  return { ok: true, status: 'created', playlist: newPl };
}

export function createInstantPersonalPlaylist(
  userId: string | null | undefined,
  initialTrack?: Track,
): UserPlaylist | null {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return null;
  const previous = readPersonalPlaylists(normalizedUserId);
  if (previous.length >= MAX_PERSONAL_PLAYLISTS) return null;

  const current = [...previous];

  if (initialTrack) {
    const item = trackToPlaylistItem(initialTrack);
    if (!item) return null;
    const rawName = (cleanMusicTitle(initialTrack.title) || initialTrack.title.trim() || 'Danh sách phát mới').slice(
      0,
      MAX_PERSONAL_PLAYLIST_NAME_LENGTH,
    );
    const newPl: UserPlaylist = {
      id: nextPlaylistId(current),
      name: rawName,
      videos: [{ ...item, added_at: Date.now() }],
    };
    current.push(newPl);
    const revision = bumpMutationRevision(normalizedUserId);
    if (!writePersonalPlaylistsCache(normalizedUserId, current)) return null;

    const syncedPl = sanitizePlaylistForApi(newPl);
    enqueuePlaylistMutation(
      normalizedUserId,
      'POST',
      ACCOUNT_PLAYLISTS_API_PATH,
      { id: syncedPl.id, name: syncedPl.name, videos: syncedPl.videos },
      previous,
      revision,
    );
    return newPl;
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
  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return null;

  const syncedPl = sanitizePlaylistForApi(newPl);
  enqueuePlaylistMutation(
    normalizedUserId,
    'POST',
    ACCOUNT_PLAYLISTS_API_PATH,
    { id: syncedPl.id, name: syncedPl.name, videos: [] },
    previous,
    revision,
  );
  return newPl;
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
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_PERSONAL_PLAYLIST_NAME_LENGTH) return false;
  if (description !== undefined && description.trim().length > MAX_PERSONAL_PLAYLIST_DESC_LENGTH) {
    return false;
  }

  const previous = readPersonalPlaylists(normalizedUserId);
  const current = previous.map((p) => ({ ...p, videos: [...p.videos] }));
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;

  target.name = trimmed;
  let patchDesc: string | undefined;
  if (description !== undefined) {
    const trimmedDesc = description.trim();
    patchDesc = trimmedDesc;
    if (trimmedDesc) {
      target.description = trimmedDesc;
    } else {
      delete target.description;
    }
  }

  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return false;

  enqueuePlaylistMutation(
    normalizedUserId,
    'PATCH',
    `${ACCOUNT_PLAYLISTS_API_PATH}/${encodeURIComponent(playlistId)}`,
    {
      name: trimmed,
      ...(patchDesc !== undefined ? { description: patchDesc } : {}),
    },
    previous,
    revision,
  );
  return true;
}

export function deletePersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
): boolean {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return false;
  const previous = readPersonalPlaylists(normalizedUserId);
  const next = previous.filter((p) => p.id !== playlistId);
  if (next.length === previous.length) return false;

  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, next)) return false;

  enqueuePlaylistMutation(
    normalizedUserId,
    'DELETE',
    `${ACCOUNT_PLAYLISTS_API_PATH}/${encodeURIComponent(playlistId)}`,
    undefined,
    previous,
    revision,
  );
  return true;
}

export function restorePersonalPlaylist(
  userId: string | null | undefined,
  playlist: UserPlaylist,
  index?: number,
): UserPlaylist | null {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return null;
  const trimmedName = playlist.name.trim();
  if (!trimmedName || trimmedName.length > MAX_PERSONAL_PLAYLIST_NAME_LENGTH || !playlist.id) return null;

  const previous = readPersonalPlaylists(normalizedUserId);
  const existing = previous.find((p) => p.id === playlist.id);
  if (existing) return existing;
  if (previous.length >= MAX_PERSONAL_PLAYLISTS) return null;

  const trimmedDesc = typeof playlist.description === 'string' ? playlist.description.trim() : '';
  if (trimmedDesc.length > MAX_PERSONAL_PLAYLIST_DESC_LENGTH) return null;

  const restored: UserPlaylist = {
    id: playlist.id,
    name: trimmedName,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    videos: playlist.videos.slice(0, MAX_PERSONAL_PLAYLIST_ITEMS).map((v) => ({ ...v })),
  };

  const current = [...previous];
  let insertIndex: number | undefined;
  if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= current.length) {
    current.splice(index, 0, restored);
    insertIndex = index;
  } else {
    current.push(restored);
  }

  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return null;

  const syncedPl = sanitizePlaylistForApi(restored);
  enqueuePlaylistMutation(
    normalizedUserId,
    'POST',
    ACCOUNT_PLAYLISTS_API_PATH,
    {
      id: syncedPl.id,
      name: syncedPl.name,
      ...(syncedPl.description ? { description: syncedPl.description } : {}),
      videos: syncedPl.videos,
      ...(insertIndex !== undefined ? { index: insertIndex } : {}),
    },
    previous,
    revision,
  );
  return restored;
}

export function reorderPersonalPlaylistTracks(
  userId: string | null | undefined,
  playlistId: string,
  fromIndex: number,
  toIndex: number,
): boolean {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return false;
  const previous = readPersonalPlaylists(normalizedUserId);
  const current = previous.map((p) => ({ ...p, videos: [...p.videos] }));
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

  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return false;

  const syncedPl = sanitizePlaylistForApi(target);
  enqueuePlaylistMutation(
    normalizedUserId,
    'PATCH',
    `${ACCOUNT_PLAYLISTS_API_PATH}/${encodeURIComponent(playlistId)}`,
    { videos: syncedPl.videos },
    previous,
    revision,
  );
  return true;
}

export function removeTrackFromPersonalPlaylist(
  userId: string | null | undefined,
  playlistId: string,
  videoId: string,
): boolean {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return false;
  const previous = readPersonalPlaylists(normalizedUserId);
  const current = previous.map((p) => ({ ...p, videos: [...p.videos] }));
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;

  const nextVideos = target.videos.filter((video) => video.id !== videoId);
  if (nextVideos.length === target.videos.length) return false;
  target.videos = nextVideos;

  const revision = bumpMutationRevision(normalizedUserId);
  if (!writePersonalPlaylistsCache(normalizedUserId, current)) return false;

  const syncedPl = sanitizePlaylistForApi(target);
  enqueuePlaylistMutation(
    normalizedUserId,
    'PATCH',
    `${ACCOUNT_PLAYLISTS_API_PATH}/${encodeURIComponent(playlistId)}`,
    { videos: syncedPl.videos },
    previous,
    revision,
  );
  return true;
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
  const onFocus = () => {
    const now = Date.now();
    const lastAt = lastServerSyncAt.get(normalizedUserId) ?? 0;
    if (now >= lastAt && now - lastAt < PERSONAL_PLAYLISTS_FOCUS_COOLDOWN_MS) return;
    lastServerSyncAt.set(normalizedUserId, now);
    void syncPersonalPlaylistsFromServer(normalizedUserId);
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
  window.addEventListener('focus', onFocus);

  lastServerSyncAt.set(normalizedUserId, Date.now());
  void syncPersonalPlaylistsFromServer(normalizedUserId);

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(PERSONAL_PLAYLISTS_EVENT, onLocalUpdate);
    window.removeEventListener('focus', onFocus);
  };
}
