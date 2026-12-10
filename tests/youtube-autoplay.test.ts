import {describe, expect, it} from 'vitest';
import {
  COLLECTION_AUTOPLAY_THRESHOLD,
  fillSlidingWindowQueue,
  nextYouTubeSongs,
  shuffleYouTubeQueue,
  transitionYouTubeQueue,
} from '../apps/web/src/player/youtubeAutoplay';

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

  it('defers fillSlidingWindowQueue while remaining collection tracks exceed COLLECTION_AUTOPLAY_THRESHOLD (7), then fills to 50 once <= 7', () => {
    expect(COLLECTION_AUTOPLAY_THRESHOLD).toBe(7);
    const album15 = Array.from({ length: 15 }, (_, i) => mkVideo(`ALB000000${String(i + 1).padStart(2, '0')}`, false, 'Album Artist'));
    const albumIds = album15.map((v) => v.id);
    const albumIdSet = new Set(albumIds);
    const pool120 = [
      ...album15,
      ...Array.from({ length: 120 }, (_, i) => mkVideo(`PL${String(i).padStart(9, '0')}`, false, `Pool Artist ${i % 10}`)),
    ];

    // 1. Play track #1 (14 remaining > 7) -> upcoming has ONLY #2..#15 (length 14), 100% fromCollection: true
    const atTrack1 = transitionYouTubeQueue({
      currentQueue: [],
      currentSlot: 0,
      hasActiveSession: false,
      selection: {
        ...album15[0],
        queue: album15,
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });

    expect(atTrack1.deferAutoplayActive).toBe(true);
    const up1 = atTrack1.queue.slice(atTrack1.currentSlot + 1);
    expect(up1).toHaveLength(14);
    expect(up1.every((v) => v.fromCollection === true)).toBe(true);

    // 2. Track #7 (8 remaining > 7) -> still pure album upcoming (length 8)
    const atTrack7 = transitionYouTubeQueue({
      currentQueue: album15,
      currentSlot: 5,
      hasActiveSession: true,
      selection: {
        ...album15[6],
        queue: album15.slice(6),
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });
    expect(atTrack7.deferAutoplayActive).toBe(true);
    const up7 = atTrack7.queue.slice(atTrack7.currentSlot + 1);
    expect(up7).toHaveLength(8);
    expect(up7.every((v) => v.fromCollection === true)).toBe(true);

    // 3. Track #8 (7 remaining <= 7) -> immediately fills 50 (7 album fromCollection:true + 43 radio fromCollection:false, 0 album dup)
    const atTrack8 = transitionYouTubeQueue({
      currentQueue: album15,
      currentSlot: 6,
      hasActiveSession: true,
      selection: {
        ...album15[7],
        queue: album15.slice(7),
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });
    expect(atTrack8.deferAutoplayActive).toBe(false);
    for (const id of albumIds) {
      expect(atTrack8.seenHistory).toContain(id);
    }
    const up8 = atTrack8.queue.slice(atTrack8.currentSlot + 1);
    expect(up8).toHaveLength(50);
    expect(up8.slice(0, 7).every((v) => v.fromCollection === true && albumIdSet.has(v.id))).toBe(true);
    expect(up8.slice(7).every((v) => v.fromCollection === false && v.manual === false && !albumIdSet.has(v.id))).toBe(true);

    // 4. Repeat='all' at track #8/15 -> does NOT load external tracks, keeps only remaining album tracks
    const atTrack8Repeat = transitionYouTubeQueue({
      currentQueue: album15,
      currentSlot: 6,
      hasActiveSession: true,
      selection: {
        ...album15[7],
        queue: album15.slice(7),
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: albumIds,
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
      repeat: 'all',
    });
    expect(atTrack8Repeat.deferAutoplayActive).toBe(true);
    expect(atTrack8Repeat.queue.slice(1)).toHaveLength(7);
    expect(atTrack8Repeat.queue.slice(1).every((v) => v.fromCollection === true)).toBe(true);

    // 5. Short album <= 8 tracks (e.g. 6 tracks -> 5 remaining <= 7) fills immediately at track #1 with 0 overlap
    const album6 = album15.slice(0, 6);
    const shortRes = transitionYouTubeQueue({
      currentQueue: [],
      currentSlot: 0,
      hasActiveSession: false,
      selection: {
        ...album6[0],
        queue: album6,
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: album6.map((v) => v.id),
      },
      pool: pool120,
      seenHistory: [],
      unavailableIds: new Set(),
      continuous: true,
    });
    expect(shortRes.deferAutoplayActive).toBe(false);
    const shortUp = shortRes.queue.slice(1);
    expect(shortUp).toHaveLength(50);
    expect(shortUp.slice(0, 5).every((v) => v.fromCollection === true)).toBe(true);
    expect(shortUp.slice(5).every((v) => v.fromCollection === false && !new Set(album6.map((x) => x.id)).has(v.id))).toBe(true);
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
