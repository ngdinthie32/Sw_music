import type {Track} from '@swmusic/contracts';
import {parseLrc} from './lrc';
import type {LyricLine} from './sampleLyrics';

const busyMessage = 'LRCLIB đang giới hạn yêu cầu. Hãy thử lại sau.';
let retryAfter = 0;

export async function fetchLyrics(track: Track, duration: number, signal: AbortSignal): Promise<LyricLine[] | 'instrumental'> {
  if (Date.now() < retryAfter) throw new Error(busyMessage);
  const url = new URL('https://lrclib.net/api/get');
  url.search = new URLSearchParams({track_name: track.title, artist_name: track.artist, duration: String(Math.round(duration))}).toString();
  if (track.album) url.searchParams.set('album_name', track.album);
  const response = await fetch(url, {signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])});
  if (response.status === 404) return [];
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After') ?? 60);
    retryAfter = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
    throw new Error(busyMessage);
  }
  if (!response.ok) throw new Error('LRCLIB tạm thời không phản hồi. Hãy thử lại sau.');
  const record = await response.json() as {duration?: number; instrumental?: boolean; syncedLyrics?: string};
  if (!Number.isFinite(record.duration) || Math.abs(record.duration! - duration) > 2.5) return [];
  if (record.instrumental) return 'instrumental';
  return typeof record.syncedLyrics === 'string' ? parseLrc(record.syncedLyrics).filter(({time}) => time <= duration) : [];
}
