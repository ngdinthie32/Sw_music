// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildLyricsIdentityKey,
  cleanLyricsTitle,
  extractPrimaryArtist,
  findActiveLyricIndex,
  LYRICS_OFFSET_STORAGE_KEY,
  lyricsStore,
  scoreLrclibCandidate,
} from './lyricsStore';

describe('lyricsStore', () => {
  beforeEach(() => {
    lyricsStore.clearCache();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('normalizes MV/edition suffixes and extracts primary artist before collaborations', () => {
    expect(cleanLyricsTitle('Chúng Ta Của Tương Lai (Official MV)')).toBe('Chúng Ta Của Tương Lai');
    expect(cleanLyricsTitle('Nàng Thơ (Official Video) [Audio]')).toBe('Nàng Thơ');
    expect(cleanLyricsTitle('Bật Tình Yêu Lên (Lyrics Video)')).toBe('Bật Tình Yêu Lên');
    expect(cleanLyricsTitle('Cắt Đôi Nỗi Sầu (Mở Rộng)')).toBe('Cắt Đôi Nỗi Sầu');
    expect(cleanLyricsTitle("Love Story (Taylor's Version)", true)).toBe('Love Story');
    expect(cleanLyricsTitle('All Too Well (TV)', true)).toBe('All Too Well');

    expect(extractPrimaryArtist('Sơn Tùng M-TP ft. Onionn')).toBe('Sơn Tùng M-TP');
    expect(extractPrimaryArtist('Tăng Duy Tân feat. Hòa Minzy')).toBe('Tăng Duy Tân');
    expect(extractPrimaryArtist('HIEUTHUHAI, HURRYKNG & Negav')).toBe('HIEUTHUHAI');
    expect(extractPrimaryArtist('Low G x Thắng')).toBe('Low G');
    expect(extractPrimaryArtist('YouTube')).toBe('');
  });

  it('auto-fetches from /api/get and serves subsequent requests from cache with 0 extra fetches', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        duration: 210,
        syncedLyrics: '[00:05.00] Dòng một\n[00:12.50] Dòng hai',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const track = {
      id: 'yt_123',
      title: 'Từng Quen (Official MV)',
      artist: 'Wren Evans ft. itsnk',
      duration_ms: 210000,
    };

    const first = await lyricsStore.ensureLyrics(track, 210);
    expect(first.status).toBe('synced');
    expect(first.source).toBe('LRCLIB');
    expect(first.lines).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(calledUrl.pathname).toBe('/api/get');
    expect(calledUrl.searchParams.get('track_name')).toBe('Từng Quen');
    expect(calledUrl.searchParams.get('artist_name')).toBe('Wren Evans');

    // Reopening panel or reading same song from another ID hits cache without fetching
    const second = await lyricsStore.ensureLyrics(track, 210);
    const aliasHit = await lyricsStore.ensureLyrics({
      id: 'album_copy_123',
      title: 'Từng Quen',
      artist: 'Wren Evans',
    }, 210);
    expect(second.lines).toEqual(first.lines);
    expect(aliasHit.lines).toEqual(first.lines);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to /api/search on 404 and scores best synced candidate', async () => {
    const fetchMock = vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.pathname === '/api/get') {
        return { ok: false, status: 404, json: async () => null };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            trackName: 'Love Story',
            artistName: 'Taylor Swift',
            duration: 235,
            plainLyrics: 'Plain text only',
          },
          {
            trackName: 'Love Story',
            artistName: 'Taylor Swift',
            duration: 236,
            syncedLyrics: '[00:10.00] We were both young when I first saw you',
          },
        ],
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const entry = await lyricsStore.ensureLyrics({
      id: 'yt_ls',
      title: "Love Story (Taylor's Version) (Official Video)",
      artist: 'Taylor Swift',
    }, 248);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(entry.status).toBe('synced');
    expect(entry.lines[0].text).toBe('We were both young when I first saw you');
  });

  it('aborts in-flight request when switching tracks quickly to prevent race conditions', async () => {
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal;
      signals.push(signal);
      if (signals.length === 1) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          duration: 180,
          syncedLyrics: '[00:04.00] Bài mới',
        }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const p1 = lyricsStore.ensureLyrics({ id: 't1', title: 'Bài 1', artist: 'Ca sĩ A' }, 180);
    const p2 = lyricsStore.ensureLyrics({ id: 't2', title: 'Bài 2', artist: 'Ca sĩ B' }, 180);

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(signals[0]?.aborted).toBe(true);
    expect(res2.status).toBe('synced');
    expect(res2.lines[0].text).toBe('Bài mới');
    expect(res1.lines).toHaveLength(0);
  });

  it('persists and clamps per-track offsetSec (±0.5s within [-15, 15]) in localStorage', () => {
    expect(lyricsStore.getOffset('track_a')).toBe(0);

    expect(lyricsStore.nudgeOffset('track_a', 0.5)).toBe(0.5);
    expect(lyricsStore.nudgeOffset('track_a', 0.5)).toBe(1);
    expect(lyricsStore.nudgeOffset('track_a', -0.5)).toBe(0.5);

    const stored = JSON.parse(window.localStorage.getItem(LYRICS_OFFSET_STORAGE_KEY) || '{}');
    expect(stored.track_a).toBe(0.5);

    expect(lyricsStore.setOffset('track_a', 25)).toBe(15);
    expect(lyricsStore.setOffset('track_a', -25)).toBe(-15);

    lyricsStore.resetOffset('track_a');
    expect(lyricsStore.getOffset('track_a')).toBe(0);
  });

  it('continues to /api/search when /api/get deviates > 4s from actual duration and refetches once when initial duration was 0', async () => {
    // 1. Verify duration rewards (+55 at <= 2.5s, +35 at <= 6s) and penalties (-25 at > 20s, -55 at > 50s)
    const exactCand = scoreLrclibCandidate(
      { trackName: 'Nàng Thơ', artistName: 'Hoàng Dũng', duration: 239, syncedLyrics: '[00:10.00] Câu 1' },
      'Nàng Thơ',
      'Hoàng Dũng',
      240,
    )!;
    const farCand = scoreLrclibCandidate(
      { trackName: 'Nàng Thơ', artistName: 'Hoàng Dũng', duration: 180, syncedLyrics: '[00:10.00] Câu 1' },
      'Nàng Thơ',
      'Hoàng Dũng',
      240,
    )!;
    expect(exactCand.score - farCand.score).toBe(110); // +55 vs -55

    // 2. When /api/get returns 200s Studio LRC for a 238s MV (diff = 38s > 4s), searches /api/search for closer synced match
    const fetchCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(input);
        fetchCalls.push(url.pathname + url.search);
        if (url.pathname === '/api/get') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trackName: 'Chúng Ta Của Hiện Tại',
              artistName: 'Sơn Tùng M-TP',
              duration: 200,
              syncedLyrics: '[00:12.00] Bản thu phòng thu',
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              trackName: 'Chúng Ta Của Hiện Tại',
              artistName: 'Sơn Tùng M-TP',
              duration: 200,
              syncedLyrics: '[00:12.00] Bản thu phòng thu',
            },
            {
              trackName: 'Chúng Ta Của Hiện Tại',
              artistName: 'Sơn Tùng M-TP',
              duration: 237,
              syncedLyrics: '[00:48.00] Bản khớp chuẩn MV',
            },
          ],
        };
      }),
    );

    const mvEntry = await lyricsStore.ensureLyrics(
      { id: 'yt-mv-1', title: 'Chúng Ta Của Hiện Tại (Official MV)', artist: 'Sơn Tùng M-TP' },
      238,
    );
    expect(fetchCalls).toHaveLength(2);
    expect(mvEntry.status).toBe('synced');
    expect(mvEntry.matchedDurationSec).toBe(237);
    expect(mvEntry.fetchedWithoutDuration).toBe(false);
    expect(mvEntry.lines[0]?.text).toBe('Bản khớp chuẩn MV');

    // 3. Initial fetch with durationSec === 0 sets fetchedWithoutDuration: true, then refetches strictly ONCE when real duration arrives (> 5s diff)
    lyricsStore.clearCache();
    fetchCalls.length = 0;

    const zeroDurTrack = { id: 'yt-zero-dur', title: 'Chúng Ta Của Hiện Tại', artist: 'Sơn Tùng M-TP' };
    const initialEntry = await lyricsStore.ensureLyrics(zeroDurTrack, 0);
    expect(initialEntry.fetchedWithoutDuration).toBe(true);
    expect(initialEntry.matchedDurationSec).toBe(200);
    expect(fetchCalls).toHaveLength(1); // /api/get returned immediately at duration=0

    // Real player reports 238s (diff = 38s > 5s) -> triggers 1-time forced refetch -> upgrades to 237s MV LRC!
    const upgradedEntry = await lyricsStore.ensureLyrics(zeroDurTrack, 238);
    expect(upgradedEntry.matchedDurationSec).toBe(237);
    expect(upgradedEntry.fetchedWithoutDuration).toBe(false);
    expect(fetchCalls).toHaveLength(3); // + /api/get + /api/search

    // Subsequent calls with even another duration never refetch again
    await lyricsStore.ensureLyrics(zeroDurTrack, 250);
    expect(fetchCalls).toHaveLength(3);
  });

  it('expires transient error cache entries after 20s TTL so reopening automatically retries, and syncs offsets across track IDs via buildLyricsIdentityKey', async () => {
    vi.useFakeTimers();
    try {
      let shouldFail = true;
      const fetchMock = vi.fn(async () => {
        if (shouldFail) {
          throw new Error('Network unreachable');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            duration: 195,
            syncedLyrics: '[00:08.00] Câu lời đã khôi phục\n[00:16.50] Câu tiếp theo',
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);

      const homeTrack = {
        id: 'curated-home-nt',
        title: 'Nàng Thơ',
        artist: 'Hoàng Dũng',
        duration_ms: 195000,
      };

      const errEntry = await lyricsStore.ensureLyrics(homeTrack, 195);
      expect(errEntry.status).toBe('error');
      expect(lyricsStore.getEntry(homeTrack).status).toBe('error');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Advance past 20_000ms short error TTL -> error is no longer frozen; automatic ensureLyrics refetches cleanly
      shouldFail = false;
      vi.advanceTimersByTime(20_100);
      expect(lyricsStore.getEntry(homeTrack).status).toBe('idle');

      const recovered = await lyricsStore.ensureLyrics(homeTrack, 195);
      expect(recovered.status).toBe('synced');
      expect(recovered.lines[0]?.text).toBe('Câu lời đã khôi phục');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // Offset adjusted on Home track is shared with the same song played from Search (yt-* ID) via buildLyricsIdentityKey
      const searchTrack = {
        id: 'yt-nangTho999A',
        title: 'Nàng Thơ (Official MV)',
        artist: 'Hoàng Dũng ft. Khách Mời',
      };
      expect(buildLyricsIdentityKey(homeTrack)).toBe(buildLyricsIdentityKey(searchTrack));

      lyricsStore.nudgeOffset(homeTrack, 1.5);
      expect(lyricsStore.getOffset(homeTrack)).toBe(1.5);
      expect(lyricsStore.getOffset(searchTrack)).toBe(1.5);

      lyricsStore.resetOffset(searchTrack);
      expect(lyricsStore.getOffset(homeTrack)).toBe(0);
      expect(lyricsStore.getOffset(searchTrack)).toBe(0);

      // Verify O(1) hint + O(log N) binary search findActiveLyricIndex
      const lines = [
        { time: 5, text: 'L0' },
        { time: 10, text: 'L1' },
        { time: 18, text: 'L2' },
        { time: 30, text: 'L3' },
      ];
      expect(findActiveLyricIndex(lines, 2, -1)).toBe(-1);
      expect(findActiveLyricIndex(lines, 5, -1)).toBe(0);
      expect(findActiveLyricIndex(lines, 9.9, 0)).toBe(0);
      expect(findActiveLyricIndex(lines, 10.1, 0)).toBe(1);
      expect(findActiveLyricIndex(lines, 45, 1)).toBe(3);
      expect(findActiveLyricIndex(lines, 12, 3)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
