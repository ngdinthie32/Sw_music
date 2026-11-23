import { describe, expect, it } from 'vitest';
import {
  DISCOVERY_FILTERS,
  filterAndOrderShelves,
  getDayOfWeekSpotlight,
  getTimeOfDayRule,
  rotateShelfTracks
} from './dynamicShelfRules';
import { ALL_CURATED_SHELVES } from '../data/curatedTracks';

describe('dynamicShelfRules', () => {
  it('returns appropriate greetings and priority shelves based on time of day', () => {
    // 08:00 AM -> Morning
    const morning = getTimeOfDayRule(new Date('2026-11-22T08:00:00'));
    expect(morning.period).toBe('morning');
    expect(morning.greeting).toContain('Chào buổi sáng');
    expect(morning.priorityShelfIds[0]).toBe('indie_viet_chill');

    // 14:00 PM -> Afternoon
    const afternoon = getTimeOfDayRule(new Date('2026-11-22T14:00:00'));
    expect(afternoon.period).toBe('afternoon');
    expect(afternoon.greeting).toContain('Chào buổi chiều');
    expect(afternoon.priorityShelfIds[0]).toBe('vpop_hot_trend');

    // 20:00 PM -> Evening
    const evening = getTimeOfDayRule(new Date('2026-11-22T20:00:00'));
    expect(evening.period).toBe('evening');
    expect(evening.greeting).toContain('Chào buổi tối');
    expect(evening.priorityShelfIds[0]).toBe('global_hot_trend');

    // 01:00 AM -> Night
    const night = getTimeOfDayRule(new Date('2026-11-22T01:00:00'));
    expect(night.period).toBe('night');
    expect(night.greeting).toContain('Giai điệu đêm khuya');
    expect(night.priorityShelfIds[0]).toBe('vpop_ballad_favorites');
  });

  it('determines the weekly day spotlight', () => {
    // Sunday is day 0
    const sunday = new Date('2026-11-22T10:00:00'); // Nov 22, 2026 is Sunday
    const spotlight = getDayOfWeekSpotlight(sunday);
    expect(spotlight.dayName).toBe('Chủ Nhật');
    expect(spotlight.highlightShelfId).toBe('vpop_ballad_favorites');
  });

  it('filters shelves cleanly by category', () => {
    const timeRule = getTimeOfDayRule(new Date('2026-11-22T14:00:00'));

    const vpopOnly = filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter: 'vpop',
      timeRule
    });
    expect(vpopOnly.length).toBeGreaterThan(0);
    expect(vpopOnly.every((s) => s.category === 'vpop' || s.id.includes('vpop'))).toBe(true);

    const kpopOnly = filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter: 'kpop',
      timeRule
    });
    expect(kpopOnly).toHaveLength(1);
    expect(kpopOnly[0].id).toBe('kpop_asian_hits');

    const internationalOnly = filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter: 'international',
      timeRule
    });
    expect(internationalOnly.length).toBeGreaterThanOrEqual(3);
  });

  it('re-orders all shelves based on time of day priority when filter is all', () => {
    const morningRule = getTimeOfDayRule(new Date('2026-11-22T08:00:00'));
    const morningOrdered = filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter: 'all',
      timeRule: morningRule
    });
    expect(morningOrdered[0].id).toBe('indie_viet_chill');
    expect(morningOrdered[1].id).toBe('vpop_ballad_favorites');
  });

  it('rotates tracks deterministically with seed', () => {
    const tracks = ALL_CURATED_SHELVES[0].tracks;
    expect(rotateShelfTracks(tracks, 0)).toEqual(tracks);

    const rotated = rotateShelfTracks(tracks, 2);
    expect(rotated).toHaveLength(tracks.length);
    expect(rotated[0].id).toBe(tracks[2].id);
    expect(rotated[rotated.length - 1].id).toBe(tracks[1].id);
  });
});
