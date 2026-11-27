import type { Track } from '@swmusic/contracts';
import type { LyricLine } from './sampleLyrics';
import { lyricsStore } from '../player/lyricsStore';

export async function fetchLyrics(
  track: Track,
  duration: number,
  _signal?: AbortSignal,
): Promise<LyricLine[] | 'instrumental'> {
  const entry = await lyricsStore.ensureLyrics(track, duration, { force: true });
  if (entry.status === 'instrumental') return 'instrumental';
  if (entry.status === 'error') {
    throw new Error(entry.errorMessage ?? 'Không thể kết nối tới LRCLIB');
  }
  return entry.lines;
}
