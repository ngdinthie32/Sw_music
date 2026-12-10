export interface LyricLine {
  time: number; // time in seconds
  text: string;
}

export const SAMPLE_LYRICS: Record<string, LyricLine[]> = {};

export function getTrackLyrics(_trackId?: string): LyricLine[] {
  return [];
}
