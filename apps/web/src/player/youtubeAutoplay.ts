import {youtubeVideoIdPattern} from '@swmusic/contracts';
import type {YouTubeVideo} from './trackSources';

const maxBatchSize = 12;

/** Selects the next batch using listening history ordered from oldest to newest. */
export function nextYouTubeSongs(
  pool: readonly YouTubeVideo[],
  recentIds: readonly string[],
  unavailableIds: ReadonlySet<string>,
  limit = 6,
): YouTubeVideo[] {
  if (!Number.isSafeInteger(limit) || limit <= 0) return [];

  const eligible = new Map<string, YouTubeVideo>();
  for (const song of pool) {
    if (!youtubeVideoIdPattern.test(song.id) || unavailableIds.has(song.id) || eligible.has(song.id)) continue;
    eligible.set(song.id, song);
  }

  const choices = [...eligible.values()];
  for (let index = choices.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [choices[index], choices[other]] = [choices[other], choices[index]];
  }

  // Pick unheard songs first, then cycle through the least recently heard when needed.
  const lastPlayedAt = new Map(recentIds.map((id, index) => [id, index]));
  choices.sort((a, b) => (lastPlayedAt.get(a.id) ?? -1) - (lastPlayedAt.get(b.id) ?? -1));
  return choices.slice(0, Math.min(limit, maxBatchSize));
}
