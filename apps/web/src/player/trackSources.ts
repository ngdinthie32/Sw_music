import {
  parseYouTubeUrl,
  youtubeVideoIdFromUrl,
  youtubeVideoIdPattern as videoIdPattern,
  OFFICIAL_YOUTUBE_ID_MAP,
  resolveOfficialYouTubeId,
  type Track,
} from '@swmusic/contracts';
export { OFFICIAL_YOUTUBE_ID_MAP, resolveOfficialYouTubeId };
export type YouTubeVideo = {
  id: string;
  title: string;
  artist?: string;
  customTitle?: boolean;
  artwork_url?: string | null;
  duration_ms?: number;
  manual?: boolean;
  fromCollection?: boolean;
};
export type YouTubeSelection = YouTubeVideo & {
  playlist?: {id: string; watchUrl: string; startIndex?: number};
  queue?: YouTubeVideo[];
  queueName?: string;
  replaceQueue?: boolean;
  playRequestId?: number;
  deferAutoplay?: boolean;
  collectionIds?: string[];
  startPaused?: boolean;
};

export function toYouTubeTrack(video: YouTubeVideo, durationSeconds?: number): Track {
  const cleanId = resolveOfficialYouTubeId(video.id);
  const resolvedDurationMs =
    typeof durationSeconds === 'number' && durationSeconds > 0
      ? Math.round(durationSeconds * 1000)
      : (typeof video.duration_ms === 'number' && video.duration_ms > 0 ? Math.round(video.duration_ms) : 0);
  return {
    id: cleanId,
    title: video.title,
    artist: video.artist || 'YouTube',
    artwork_url: video.artwork_url || `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    provider: 'youtube',
    youtube_id: cleanId,
    source_url: `https://www.youtube.com/watch?v=${cleanId}`,
    streamable: true,
    analytics_allowed: false,
    duration_ms: resolvedDurationMs,
  };
}

export function extractYouTubeId(value: string): string | null {
  const url = parseYouTubeUrl(value);
  const id = url ? youtubeVideoIdFromUrl(url) : null;
  return id;
}

export function youtubeWatchUrl(id: string | null | undefined) {
  const safeId = id;
  return safeId && videoIdPattern.test(safeId) ? `https://www.youtube.com/watch?v=${safeId}` : null;
}

export function parseYouTubeSelection(value: string): YouTubeSelection | null {
  const url = parseYouTubeUrl(value);
  if (!url) return null;
  const rawId = youtubeVideoIdFromUrl(url);
  const id = rawId;
  const playlistIds = url.searchParams.getAll('list');
  if (playlistIds.length > 1 || (playlistIds.length === 1 && !/^[\w-]{3,128}$/.test(playlistIds[0]))) return null;
  const list = playlistIds[0];
  if (list && (id || (url.hostname !== 'youtu.be' && url.pathname === '/playlist'))) {
    const index = url.searchParams.get('index');
    const startIndex = index && /^[1-9]\d{0,5}$/.test(index) ? Number(index) - 1 : undefined;
    const watchUrl = new URL(id ? `https://www.youtube.com/watch?v=${id}` : 'https://www.youtube.com/playlist');
    watchUrl.searchParams.set('list', list);
    if (startIndex !== undefined) watchUrl.searchParams.set('index', String(startIndex + 1));
    if (id && url.searchParams.get('start_radio') === '1') watchUrl.searchParams.set('start_radio', '1');
    return {id: id ?? '', title: 'Danh sách phát YouTube', playlist: {id: list, watchUrl: watchUrl.href, startIndex}};
  }
  return id ? {id, title: 'Video YouTube'} : null;
}

export function youtubeDestination(query: string) {
  const href = youtubeWatchUrl(extractYouTubeId(query));
  return href
    ? { href, label: 'Mở video trên YouTube', isVideo: true }
    : { href: `https://music.youtube.com/search?q=${encodeURIComponent(query)}`, label: 'Tìm trên YouTube Music', isVideo: false };
}

export function youtubeTrackLink(track: Pick<Track, 'title' | 'artist' | 'source_url' | 'youtube_id'>) {
  return youtubeWatchUrl(track.youtube_id) ?? youtubeWatchUrl(extractYouTubeId(track.source_url))
    ?? youtubeDestination(`${track.title} ${track.artist}`).href;
}

export function youtubeTrackSelection(track: Pick<Track, 'title' | 'artist' | 'source_url' | 'youtube_id'>): YouTubeSelection | null {
  const rawId = track.youtube_id && videoIdPattern.test(track.youtube_id)
    ? track.youtube_id
    : (track.source_url ? extractYouTubeId(track.source_url) : null);
  const id = rawId;
  return id ? {id, title: track.title, artist: track.artist} : null;
}

export function isInAppTrack(track: Track) {
  return track.provider !== 'youtube' && track.streamable;
}

export function cleanMusicTitle(rawTitle: string): string {
  if (!rawTitle) return '';
  return rawTitle
    .replace(/\s*[\(\[](?:Official\s*(?:Music\s*)?(?:Video|Audio|Lyric\s*Video|MV|Visualizer)|MV|Lyric\s*Video|Lyrics|Audio|Audio\s*Official|Video\s*Official|HD|4K|1080p|Remix|Live|Prod\.[^()[\]]+)[\)\]]/gi, '')
    .replace(/\s*\|\s*(?:Official\s*(?:Music\s*)?(?:Video|Audio|MV)|MV|Lyric\s*Video|Lyrics|Audio|Top\s*\d+|Billboard.*|PulsePlanetCharts.*|Republic\s*Records.*).*$/gi, '')
    .replace(/\s*-\s*(?:Official\s*(?:Music\s*)?(?:Video|Audio|MV)|MV).*$/gi, '')
    .replace(/\s*\(\d{1,2}\/\d{1,2}\/\d{2,4}\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
