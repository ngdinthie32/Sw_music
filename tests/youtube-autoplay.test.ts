import {describe, expect, it} from 'vitest';
import {fillSlidingWindowQueue, nextYouTubeSongs, shuffleYouTubeQueue, transitionYouTubeQueue} from '../apps/web/src/player/youtubeAutoplay';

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

describe('transitionYouTubeQueue', () => {
  const mkVideo = (id: string, manual = false, artist = 'Hoàng Dũng') => ({
    id,
    title: `Song ${id}`,
    artist,
    manual,
  });

  const pool = Array.from({ length: 65 }, (_, i) => mkVideo(`P${String(i).padStart(10, '0')}`, false, `Artist ${i % 6}`));

  it('pushes A to seenHistory, keeps manual and auto upcoming, and strips A/B when replaceQueue=false', () => {
    const a = mkVideo('AAAAAAAAAAA');
    const b = mkVideo('BBBBBBBBBBB');
    const manualTrack = mkVideo('MMMMMMMMMMM', true, 'Wren Evans');
    const autoNext = mkVideo('NNNNNNNNNNN', false, 'Vũ.');

    const res = transitionYouTubeQueue({
      currentQueue: [a, manualTrack, b, autoNext],
      currentSlot: 0,
      hasActiveSession: true,
      selection: { ...b, queue: [b, mkVideo('XXXXXXXXXXX')], replaceQueue: false },
      pool,
      seenHistory: ['OOOOOOOOOOO'],
      unavailableIds: new Set(),
      continuous: true,
    });

    expect(res.seenHistory).toContain('AAAAAAAAAAA');
    expect(res.queue[0].id).toBe('BBBBBBBBBBB');
    const upcomingIds = res.queue.slice(1).map((v) => v.id);
    expect(upcomingIds).not.toContain('AAAAAAAAAAA');
    expect(upcomingIds).not.toContain('BBBBBBBBBBB');
    expect(upcomingIds[0]).toBe('MMMMMMMMMMM');
    expect(res.queue[1].manual).toBe(true);
    expect(upcomingIds).toContain('NNNNNNNNNNN');
    expect(upcomingIds.length).toBe(50);
  });

  it('keeps pinned manual tracks first and replaces automatic upcoming when replaceQueue=true', () => {
    const a = mkVideo('AAAAAAAAAAA');
    const manualTrack = mkVideo('MMMMMMMMMMM', true, 'Wren Evans');
    const oldAuto = mkVideo('NNNNNNNNNNN', false, 'Vũ.');
    const alb1 = mkVideo('ALBUM111111', false, 'Phùng Khánh Linh');
    const alb2 = mkVideo('ALBUM222222', false, 'Phùng Khánh Linh');

    const res = transitionYouTubeQueue({
      currentQueue: [a, manualTrack, oldAuto],
      currentSlot: 0,
      hasActiveSession: true,
      selection: { ...alb1, queue: [alb1, alb2, a], replaceQueue: true },
      pool,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });

    expect(res.seenHistory).toContain('AAAAAAAAAAA');
    expect(res.queue[0].id).toBe('ALBUM111111');
    expect(res.queue[1].id).toBe('MMMMMMMMMMM');
    expect(res.queue[1].manual).toBe(true);
    expect(res.queue[2].id).toBe('ALBUM222222');
    const upcomingIds = res.queue.slice(1).map((v) => v.id);
    expect(upcomingIds).not.toContain('AAAAAAAAAAA');
    expect(upcomingIds).not.toContain('NNNNNNNNNNN');
    expect(upcomingIds.length).toBe(50);
  });

  it('defers fillSlidingWindowQueue while remaining album tracks exist when deferAutoplay=true, and fills 50 non-album tracks from the last track', () => {
    const album6 = Array.from({ length: 6 }, (_, i) => mkVideo(`ALB0000000${i + 1}`, false, 'Album Artist'));
    const albumIds = album6.map((v) => v.id);
    const pool120 = [
      ...album6,
      ...Array.from({ length: 120 }, (_, i) => mkVideo(`PL${String(i).padStart(9, '0')}`, false, `Pool Artist ${i % 10}`)),
    ];

    // 1. Start playing track #1 with deferAutoplay: true -> upcoming has ONLY #2..#6 (length 5)
    const startRes = transitionYouTubeQueue({
      currentQueue: [],
      currentSlot: 0,
      hasActiveSession: false,
      selection: {
        ...album6[0],
        queue: album6,
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });

    expect(startRes.deferAutoplayActive).toBe(true);
    expect(startRes.queue.map((v) => v.id)).toEqual(albumIds);
    expect(startRes.queue.slice(startRes.currentSlot + 1)).toHaveLength(5);

    // 2. Open directly from track #6 (the last album track) -> flushes all 6 album IDs into seenHistory and fills 50 non-album tracks
    const lastRes = transitionYouTubeQueue({
      currentQueue: album6,
      currentSlot: 0,
      hasActiveSession: true,
      selection: {
        ...album6[5],
        queue: [album6[5]],
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });

    expect(lastRes.deferAutoplayActive).toBe(false);
    for (const id of albumIds) {
      expect(lastRes.seenHistory).toContain(id);
    }
    const lastUpcoming = lastRes.queue.slice(lastRes.currentSlot + 1);
    expect(lastUpcoming).toHaveLength(50);
    const albumIdSet = new Set(albumIds);
    expect(lastUpcoming.some((v) => albumIdSet.has(v.id))).toBe(false);
  });

  it('shuffles only non-manual upcoming tracks and restores original order when disabled', () => {
    const cur = mkVideo('CUR00000000');
    const man = mkVideo('MAN00000001', true);
    const a1 = mkVideo('AUT00000001');
    const a2 = mkVideo('AUT00000002');
    const a3 = mkVideo('AUT00000003');
    const queue = [cur, man, a1, a2, a3];

    const shuffled = shuffleYouTubeQueue(queue, 0, true, undefined, () => 0);
    expect(shuffled.queue[0].id).toBe('CUR00000000');
    expect(shuffled.queue[1].id).toBe('MAN00000001');
    expect(shuffled.queue[1].manual).toBe(true);
    expect(shuffled.queue.slice(2).map((v) => v.id)).toEqual(['AUT00000002', 'AUT00000003', 'AUT00000001']);
    expect(shuffled.shuffleOrder).toEqual(['AUT00000001', 'AUT00000002', 'AUT00000003']);

    const restored = shuffleYouTubeQueue(shuffled.queue, 0, false, shuffled.shuffleOrder);
    expect(restored.shuffleOrder).toBeUndefined();
    expect(restored.queue.map((v) => v.id)).toEqual(['CUR00000000', 'MAN00000001', 'AUT00000001', 'AUT00000002', 'AUT00000003']);
  });

  it('pauses MAX_HISTORY trimming and auto-refill when repeat is "all" or "one"', () => {
    const queue = Array.from({ length: 51 }, (_, i) => mkVideo(`Q${String(i).padStart(10, '0')}`));

    const allRes = fillSlidingWindowQueue(queue, 25, pool, [], new Set(), 50, { continuous: true, repeat: 'all' });
    expect(allRes.currentSlot).toBe(25);
    expect(allRes.queue).toHaveLength(51);
    expect(allRes.addedCount).toBe(0);

    const oneRes = fillSlidingWindowQueue(queue, 25, pool, [], new Set(), 50, { continuous: true, repeat: 'one' });
    expect(oneRes.currentSlot).toBe(25);
    expect(oneRes.queue).toHaveLength(51);
    expect(oneRes.addedCount).toBe(0);
  });
});
