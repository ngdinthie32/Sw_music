// apps/web/src/player/dynamicShelfRules.ts
import type { Track } from '@swmusic/contracts';
import type { CuratedShelfData } from '../data/curatedTracks';

export type DiscoveryFilter =
  | 'all'
  | 'for_you'
  | 'vpop'
  | 'chill'
  | 'energy'
  | 'international'
  | 'kpop';

export interface FilterOption {
  id: DiscoveryFilter;
  label: string;
}

export const DISCOVERY_FILTERS: FilterOption[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'for_you', label: 'Dành cho bạn' },
  { id: 'vpop', label: 'V-Pop' },
  { id: 'chill', label: 'Chill & Acoustic' },
  { id: 'energy', label: 'Năng lượng & Party' },
  { id: 'international', label: 'Quốc tế' },
  { id: 'kpop', label: 'K-Pop' }
];

export interface TimeOfDayRule {
  period: 'morning' | 'afternoon' | 'evening' | 'night';
  greeting: string;
  subtitle: string;
  badge: string;
  priorityShelfIds: string[];
}

export function getTimeOfDayRule(now: Date = new Date()): TimeOfDayRule {
  const hour = now.getHours();

  if (hour >= 5 && hour < 11.5) {
    return {
      period: 'morning',
      greeting: 'Chào buổi sáng',
      subtitle: 'Khởi đầu ngày mới với những giai điệu mộc mạc và cảm xúc sâu lắng',
      badge: 'Cà phê sáng & Thư thái',
      priorityShelfIds: [
        'indie_viet_chill',
        'vpop_ballad_favorites',
        'phung_khanh_linh_vpop',
        'global_hot_trend',
        'kpop_asian_hits',
        'the_weeknd_hits',
        'pop_dance_energy'
      ]
    };
  }

  if (hour >= 11.5 && hour < 17.5) {
    return {
      period: 'afternoon',
      greeting: 'Chào buổi chiều',
      subtitle: 'Tiếp thêm năng lượng làm việc và bắt trọn nhịp điệu hot hits thịnh hành',
      badge: 'Năng lượng & Tập trung',
      priorityShelfIds: [
        'vpop_hot_trend',
        'pop_dance_energy',
        'global_hot_trend',
        'kpop_asian_hits',
        'vpop_ballad_favorites',
        'indie_viet_chill',
        'the_weeknd_hits'
      ]
    };
  }

  if (hour >= 17.5 && hour < 22.5) {
    return {
      period: 'evening',
      greeting: 'Chào buổi tối',
      subtitle: 'Thư giãn sau ngày dài cùng bảng xếp hạng âm nhạc quốc tế và trong nước',
      badge: 'Thư giãn buổi tối',
      priorityShelfIds: [
        'global_hot_trend',
        'kpop_asian_hits',
        'vpop_hot_trend',
        'the_weeknd_hits',
        'pop_dance_energy',
        'vpop_ballad_favorites',
        'indie_viet_chill'
      ]
    };
  }

  return {
    period: 'night',
    greeting: 'Giai điệu đêm khuya',
    subtitle: 'Không gian tĩnh lặng cùng những bản ballad tình cảm và R&B ngọt ngào',
    badge: 'Đêm muộn & Sâu lắng',
    priorityShelfIds: [
      'vpop_ballad_favorites',
      'indie_viet_chill',
      'the_weeknd_hits',
      'phung_khanh_linh_vpop',
      'doja_cat_hits',
      'global_hot_trend'
    ]
  };
}

export interface DayOfWeekSpotlight {
  dayIndex: number;
  dayName: string;
  themeTitle: string;
  highlightShelfId: string;
}

const DAY_THEMES: DayOfWeekSpotlight[] = [
  { dayIndex: 0, dayName: 'Chủ Nhật', themeTitle: 'Chủ nhật thảnh thơi bên ly cà phê', highlightShelfId: 'vpop_ballad_favorites' },
  { dayIndex: 1, dayName: 'Thứ Hai', themeTitle: 'Khởi động tuần mới bùng nổ', highlightShelfId: 'vpop_hot_trend' },
  { dayIndex: 2, dayName: 'Thứ Ba', themeTitle: 'Bắt nhịp xu hướng Gen Z', highlightShelfId: 'vpop_hot_trend' },
  { dayIndex: 3, dayName: 'Thứ Tư', themeTitle: 'Giữa tuần thư giãn sâu lắng', highlightShelfId: 'indie_viet_chill' },
  { dayIndex: 4, dayName: 'Thứ Năm', themeTitle: 'Âm nhạc không biên giới', highlightShelfId: 'global_hot_trend' },
  { dayIndex: 5, dayName: 'Thứ Sáu', themeTitle: 'Bùng cháy cùng K-Pop & Dance', highlightShelfId: 'kpop_asian_hits' },
  { dayIndex: 6, dayName: 'Thứ Bảy', themeTitle: 'Party cuối tuần cuồng nhiệt', highlightShelfId: 'pop_dance_energy' }
];

export function getDayOfWeekSpotlight(now: Date = new Date()): DayOfWeekSpotlight {
  const day = now.getDay();
  return DAY_THEMES[day] ?? DAY_THEMES[0];
}

/**
 * Rotate tracks deterministically according to seed without dropping any songs.
 */
export function rotateShelfTracks(tracks: Track[], seed = 0): Track[] {
  if (seed <= 0 || tracks.length <= 1) return tracks;
  const offset = seed % tracks.length;
  if (offset === 0) return tracks;
  return [...tracks.slice(offset), ...tracks.slice(0, offset)];
}

export function filterAndOrderShelves({
  shelves,
  filter,
  timeRule,
  shelfSeeds = {}
}: {
  shelves: CuratedShelfData[];
  filter: DiscoveryFilter;
  timeRule: TimeOfDayRule;
  shelfSeeds?: Record<string, number>;
}): CuratedShelfData[] {
  let matched = shelves;

  if (filter === 'vpop') {
    matched = shelves.filter((s) => s.category === 'vpop' || s.id.includes('vpop'));
  } else if (filter === 'chill') {
    matched = shelves.filter(
      (s) => s.category === 'chill' || s.moodTags?.includes('chill') || s.moodTags?.includes('ballad')
    );
  } else if (filter === 'energy') {
    matched = shelves.filter(
      (s) => s.category === 'energy' || s.moodTags?.includes('energy') || s.moodTags?.includes('party')
    );
  } else if (filter === 'international') {
    matched = shelves.filter((s) => s.category === 'international');
  } else if (filter === 'kpop') {
    matched = shelves.filter((s) => s.category === 'kpop');
  }

  // When viewing 'all' or 'for_you', order by time-of-day contextual priority
  if (filter === 'all' || filter === 'for_you') {
    const priorityIndex = new Map(timeRule.priorityShelfIds.map((id, index) => [id, index]));
    matched = [...matched].sort((a, b) => {
      const idxA = priorityIndex.get(a.id) ?? 999;
      const idxB = priorityIndex.get(b.id) ?? 999;
      return idxA - idxB;
    });
  }

  // Apply track rotation if any seed is set
  return matched.map((shelf) => {
    const seed = shelfSeeds[shelf.id] ?? 0;
    if (seed <= 0) return shelf;
    return {
      ...shelf,
      tracks: rotateShelfTracks(shelf.tracks, seed)
    };
  });
}
