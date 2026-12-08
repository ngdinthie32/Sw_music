import {describe, it, expect} from 'vitest';
import {
  generateDailyMixes,
  getTodayDateString,
  millisecondsUntilVietnamDayChanges,
} from '../apps/web/src/player/dailyMixEngine';

describe('dailyMixEngine', () => {
  it('rolls over at midnight in Vietnam independent of the host time zone', () => {
    const beforeMidnight = new Date('2026-11-16T16:59:59.999Z');
    const midnight = new Date('2026-11-16T17:00:00.000Z');

    expect(getTodayDateString(beforeMidnight)).toBe('2026-11-16');
    expect(millisecondsUntilVietnamDayChanges(beforeMidnight)).toBe(1);
    expect(getTodayDateString(midnight)).toBe('2026-11-17');
    expect(millisecondsUntilVietnamDayChanges(midnight)).toBe(86_400_000);
  });

  it('generates 4 valid Daily Mixes for today', () => {
    const mixes = generateDailyMixes('2026-11-16');
    expect(mixes).toHaveLength(4);

    expect(mixes[0].title).toBe('Daily Mix 1');
    expect(mixes[1].title).toBe('Daily Mix 2');
    expect(mixes[2].title).toBe('Daily Mix 3');
    expect(mixes[3].title).toBe('Daily Mix 4');

    mixes.forEach((mix) => {
      expect(mix.tracks).toHaveLength(8);
      expect(new Set(mix.tracks.map((track) => track.youtube_id)).size).toBe(mix.tracks.length);
      expect(mix.gradient).toContain('linear-gradient');
      expect(mix.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(mix.date).toBe('2026-11-16');

      mix.tracks.forEach((track) => {
        expect(track.id).toBeTruthy();
        expect(track.title).toBeTruthy();
        expect(track.artist).toBeTruthy();
        expect(track.provider).toBe('youtube');
        expect(track.youtube_id).toMatch(/^[a-zA-Z0-9_-]{11}$/);
        expect(track.source_url).toBe(`https://www.youtube.com/watch?v=${track.youtube_id}`);
        expect(track.streamable).toBe(false);
        expect(track.stream_url).toBeUndefined();
        expect(track.analytics_allowed).toBe(false);
      });
    });
  });

  it('produces deterministic output for the same date and salt', () => {
    const run1 = generateDailyMixes('2026-11-16', 2);
    const run2 = generateDailyMixes('2026-11-16', 2);

    expect(run1).toEqual(run2);
  });

  it.each([
    ['on a new day', '2026-11-17', 0],
    ['on the next manual refresh', '2026-11-16', 1],
  ] as const)('changes the first track and membership of each mix %s', (_label, day, variation) => {
    const initial = generateDailyMixes('2026-11-16');
    const latest = generateDailyMixes(day, variation);

    initial.forEach((mix, index) => {
      const initialIds = mix.tracks.map((track) => track.youtube_id);
      const latestIds = latest[index].tracks.map((track) => track.youtube_id);

      expect(initialIds[0]).not.toBe(latestIds[0]);
      expect(initialIds.sort()).not.toEqual(latestIds.sort());
    });
  });

  it('keeps id: daily_mix_international and contains zero V-Pop tracks when filtered by mood: international', () => {
    const internationalMixes = generateDailyMixes('2026-11-16', 0, { selectedMood: 'international' });
    expect(internationalMixes).toHaveLength(1);
    expect(internationalMixes[0].id).toBe('daily_mix_international');
    expect(internationalMixes[0].title).toBe('Daily Mix 3');

    // Verify all tracks in the mix belong to international artists (The Weeknd, Doja Cat, Bruno Mars, Lady Gaga, etc.)
    const vpopArtists = ['Hoàng Dũng', 'Phùng Khánh Linh', 'Vũ.', 'Sơn Tùng M-TP', 'Wren Evans', 'MONO'];
    for (const track of internationalMixes[0].tracks) {
      expect(vpopArtists.some((va) => track.artist.includes(va))).toBe(false);
    }
  });

  it('normalizes yt- prefixed excludeTrackIds so yt-zepHPnUDROE excludes youtube_id zepHPnUDROE from Daily Mix priority', () => {
    // Find a variation where zepHPnUDROE appears in Daily Mix 2 without exclusions
    let matchingVariation = 0;
    let baselineHasTarget = false;
    for (let v = 0; v < 40; v++) {
      const candidateMixes = generateDailyMixes('2026-11-16', v, { selectedMood: 'genz' });
      if (candidateMixes[0].tracks.some((t) => t.youtube_id === 'zepHPnUDROE')) {
        matchingVariation = v;
        baselineHasTarget = true;
        break;
      }
    }
    expect(baselineHasTarget).toBe(true);

    const filteredMixes = generateDailyMixes('2026-11-16', matchingVariation, {
      selectedMood: 'genz',
      excludeTrackIds: ['yt-zepHPnUDROE'],
    });
    expect(filteredMixes[0].tracks).toHaveLength(8);
    expect(filteredMixes[0].tracks.some((t) => t.youtube_id === 'zepHPnUDROE')).toBe(false);
  });
});
