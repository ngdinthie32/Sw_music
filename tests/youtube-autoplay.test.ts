import {describe, expect, it} from 'vitest';
import {nextYouTubeSongs} from '../apps/web/src/player/youtubeAutoplay';

const songIds = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'];
const pool = songIds.map((id) => ({id, title: id}));

describe('nextYouTubeSongs', () => {
  it('prioritizes unheard songs and filters duplicates, invalid IDs and unplayable songs', () => {
    const [played, unheard, blocked, recent] = songIds;
    const batch = nextYouTubeSongs(
      [...pool, {...pool[1]}, {id: 'invalid', title: 'Invalid'}],
      [played, recent],
      new Set([blocked]),
    );
    expect(batch.map(({id}) => id)).toEqual([unheard, played, recent]);
  });

  it('refills repeatedly without returning the immediately previous song when alternatives exist', () => {
    const history: string[] = [];
    for (let step = 0; step < 20; step++) {
      const batch = nextYouTubeSongs(pool, history, new Set(), 2);
      expect(batch).toHaveLength(2);
      expect(batch[0].id).not.toBe(history.at(-1));
      expect(batch[0].id).not.toBe(batch[1].id);
      history.push(...batch.map(({id}) => id));
    }
    expect(new Set(history)).toEqual(new Set(songIds));
  });

  it('recycles the last eligible song and stops when every song is unavailable', () => {
    expect(nextYouTubeSongs(pool, [songIds[0]], new Set(songIds.slice(1)))).toEqual([pool[0]]);
    expect(nextYouTubeSongs(pool, [], new Set(songIds))).toEqual([]);
  });

  it('bounds each batch even when asked for more songs', () => {
    const largePool = Array.from({length: 24}, (_, index) => ({id: String(index).padStart(11, '0'), title: 'Song'}));
    expect(nextYouTubeSongs(largePool, [], new Set(), 1000)).toHaveLength(12);
    expect(nextYouTubeSongs(largePool, [], new Set(), 0)).toEqual([]);
  });
});
