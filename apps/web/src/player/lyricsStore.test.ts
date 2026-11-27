// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanLyricsTitle,
  extractPrimaryArtist,
  LYRICS_OFFSET_STORAGE_KEY,
  lyricsStore,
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
});
