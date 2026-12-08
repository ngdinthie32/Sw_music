import { resolveOfficialYouTubeId, youtubeVideoIdPattern, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES, ALL_HOT_TRACKS } from '../data/curatedTracks';
import { getOpenCatalogTrack } from '../data/openCatalog';
import { youtubeCuratedSongPool } from '../data/youtubeDiscoveryCatalog';
import { toYouTubeTrack } from './trackSources';

export interface PendingSeekLock {
  trackId: string;
  ytId: string | null;
  timeSec: number;
}

export function formatShareTimestamp(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const mins = String(Math.floor(whole / 60)).padStart(2, '0');
  const secs = String(whole % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function extractNormalizedYouTubeId(
  track: { id?: string; youtube_id?: string; provider?: string } | null | undefined,
): string | null {
  if (!track) return null;
  const raw = track.youtube_id
    || (track.id?.startsWith('yt-') ? track.id.slice(3) : '')
    || (track.provider === 'youtube' ? track.id ?? '' : '');
  if (!raw) return null;
  const clean = resolveOfficialYouTubeId(raw);
  return youtubeVideoIdPattern.test(clean) ? clean : null;
}

export function isPlaceholderYouTubeMeta(
  title?: string | null,
  artist?: string | null,
): boolean {
  const cleanTitle = title?.trim() ?? '';
  const cleanArtist = artist?.trim() ?? '';
  if (!cleanTitle || !cleanArtist) return true;
  if (cleanTitle === 'Video YouTube' || cleanTitle === 'YouTube Audio') return true;
  if (cleanArtist === 'YouTube' && (cleanTitle === 'Video YouTube' || cleanTitle === 'YouTube Audio')) {
    return true;
  }
  return false;
}

export function cleanYouTubeChannelAuthor(rawAuthor?: string | null): string {
  const cleaned = (rawAuthor ?? '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+official$/i, '')
    .trim();
  return cleaned || 'YouTube';
}

export function isShareableTrack(track: Track | null | undefined): boolean {
  if (!track || !track.id) return false;
  if (track.id.startsWith('local:')) return false;
  if ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile) && !track.youtube_id) {
    return false;
  }
  return true;
}

export function resolveShareableTrackId(track: Track | null | undefined): string | null {
  if (!isShareableTrack(track) || !track) return null;
  const ytId = extractNormalizedYouTubeId(track);
  if (ytId) {
    return `yt-${ytId}`;
  }
  return track.id;
}

export function buildTrackShareUrl(
  track: Track | null | undefined,
  startSec?: number,
  baseOrigin?: string,
): string | null {
  const shareId = resolveShareableTrackId(track);
  if (!shareId) return null;
  const origin = baseOrigin !== undefined
    ? baseOrigin
    : (typeof window !== 'undefined' ? window.location.origin : '');
  const roundedSec = typeof startSec === 'number' && Number.isFinite(startSec)
    ? Math.max(0, Math.round(startSec))
    : 0;
  const timeSuffix = roundedSec > 0 ? `&t=${roundedSec}` : '';
  return `${origin}/?play=${encodeURIComponent(shareId)}${timeSuffix}`;
}

export function parseDeepLinkParams(
  search: string,
): { playId: string; timeSec: number; cleanedSearch: string } | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const rawPlay = params.get('play')?.trim() ?? '';
  if (!rawPlay) return null;

  const rawT = params.get('t');
  const parsedT = rawT !== null && rawT.trim() !== '' ? Number(rawT) : 0;
  const timeSec = Number.isFinite(parsedT) && parsedT > 0 ? Math.round(parsedT) : 0;

  params.delete('play');
  params.delete('t');
  const remaining = params.toString();
  return {
    playId: rawPlay,
    timeSec,
    cleanedSearch: remaining ? `?${remaining}` : '',
  };
}

let cachedShareCatalog: { byId: Map<string, Track>; byYtId: Map<string, Track> } | null = null;

function getShareCatalogIndex(): { byId: Map<string, Track>; byYtId: Map<string, Track> } {
  if (cachedShareCatalog) return cachedShareCatalog;
  const byId = new Map<string, Track>();
  const byYtId = new Map<string, Track>();

  const register = (track: Track) => {
    if (!byId.has(track.id)) byId.set(track.id, track);
    const ytId = extractNormalizedYouTubeId(track);
    if (ytId) {
      if (!byYtId.has(ytId)) byYtId.set(ytId, track);
      if (!byId.has(`yt-${ytId}`)) byId.set(`yt-${ytId}`, track);
    }
  };

  for (const track of ALL_HOT_TRACKS) register(track);
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) register(track);
  }
  for (const album of CURATED_ALBUMS) {
    const playable = albumTracksToAllPlayable(album.tracks ?? [], album.cover_url);
    for (const track of playable) {
      register(album.release_title && !track.album ? { ...track, album: album.release_title } : track);
    }
  }
  for (const video of youtubeCuratedSongPool) {
    register(toYouTubeTrack(video, (video.duration_ms ?? 210000) / 1000));
  }

  cachedShareCatalog = { byId, byYtId };
  return cachedShareCatalog;
}

export function resolveDeepLinkTrack(
  rawPlayId: string,
  extraTracks: readonly Track[] = [],
): Track | null {
  const playId = rawPlayId.trim();
  if (!playId || playId.startsWith('local:')) return null;

  for (const extra of extraTracks) {
    if (extra.id === playId) return extra;
  }

  const openTrack = getOpenCatalogTrack(playId);
  if (openTrack) return openTrack;

  const catalog = getShareCatalogIndex();
  const byExactId = catalog.byId.get(playId);
  if (byExactId) return byExactId;

  const candidateYtRaw = playId.startsWith('yt-') ? playId.slice(3) : playId;
  const normYt = resolveOfficialYouTubeId(candidateYtRaw);
  if (youtubeVideoIdPattern.test(normYt)) {
    for (const extra of extraTracks) {
      if (extractNormalizedYouTubeId(extra) === normYt) return extra;
    }
    const fromCatalog = catalog.byYtId.get(normYt);
    if (fromCatalog) return fromCatalog;

    return {
      ...toYouTubeTrack({ id: normYt, title: 'Video YouTube', artist: 'YouTube' }, 0),
      id: `yt-${normYt}`,
      analytics_allowed: false,
    };
  }

  return null;
}

export function createPendingSeekLock(track: Track, timeSec: number): PendingSeekLock | null {
  const safeSec = Number.isFinite(timeSec) ? Math.max(0, Math.round(timeSec)) : 0;
  if (safeSec <= 0) return null;
  const ytId = extractNormalizedYouTubeId(track);
  return {
    trackId: track.id,
    ytId,
    timeSec: safeSec,
  };
}

export function doesTrackMatchPendingSeek(
  candidate: { id?: string; youtube_id?: string; provider?: string } | null | undefined,
  lock: PendingSeekLock | null,
): boolean {
  if (!candidate || !lock) return false;
  if (candidate.id && candidate.id === lock.trackId) return true;
  if (lock.ytId) {
    const candidateYt = extractNormalizedYouTubeId(candidate)
      ?? (candidate.id && youtubeVideoIdPattern.test(resolveOfficialYouTubeId(candidate.id))
        ? resolveOfficialYouTubeId(candidate.id)
        : null);
    if (candidateYt && candidateYt === lock.ytId) return true;
  }
  return false;
}

