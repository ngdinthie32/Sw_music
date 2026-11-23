import { describe, it, expect } from 'vitest';
import { buildComprehensiveRadioPool, startAudioRadioQueue } from '../apps/web/src/player/audioRadio';
import { cleanMusicTitle } from '../apps/web/src/player/trackSources';
import { ALL_HOT_TRACKS } from '../apps/web/src/data/curatedTracks';
import type { Track } from '@swmusic/contracts';

describe('Comprehensive Radio & Title Cleaning', () => {
  it('cleanMusicTitle strips noisy YouTube video suffixes', () => {
    expect(cleanMusicTitle('Sơn Tùng M-TP | ĐỪNG LÀM TRÁI TIM ANH ĐAU | OFFICIAL MUSIC VIDEO')).toBe('Sơn Tùng M-TP | ĐỪNG LÀM TRÁI TIM ANH ĐAU');
    expect(cleanMusicTitle('Sabrina Carpenter - Espresso (Official Music Video)')).toBe('Sabrina Carpenter - Espresso');
    expect(cleanMusicTitle('tlinh - nếu lúc đó (ft. 2pillz) [Official MV]')).toBe('tlinh - nếu lúc đó (ft. 2pillz)');
    expect(cleanMusicTitle('Songs Hot 100 Singles | Top 100 of Nov 10, 2026 / Top 100 Hits Billboard News')).toBe('Songs Hot 100 Singles');
    expect(cleanMusicTitle('Chìm Sâu [Lyric Video]')).toBe('Chìm Sâu');
  });

  it('buildComprehensiveRadioPool builds diverse pool beyond Kevin MacLeod tracks', () => {
    const mockCurated: Track[] = ALL_HOT_TRACKS;
    const pool = buildComprehensiveRadioPool([], mockCurated);

    expect(pool.length).toBeGreaterThan(mockCurated.length);
    // Verifies that real curated songs exist in the radio pool
    const hasCurated = pool.some((t) => t.title.includes('Nàng Thơ') || t.artist.includes('Sơn Tùng') || t.title.includes('Espresso') || t.artist.includes('Sabrina Carpenter'));
    expect(hasCurated).toBe(true);

    // Verifies startAudioRadioQueue can shuffle and select from the diverse pool
    const initialQueue = { entries: [] };
    const queue = startAudioRadioQueue(initialQueue, pool, undefined);
    expect(queue.entries.length).toBeGreaterThan(0);
  });
});
