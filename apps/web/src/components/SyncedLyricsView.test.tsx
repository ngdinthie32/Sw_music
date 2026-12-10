// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import type { Track } from '@swmusic/contracts';

const mocks = vi.hoisted(() => ({ seek: vi.fn(), reducedMotion: false }));
vi.mock('../player/engine', () => ({ player: { seek: mocks.seek } }));
import { lyricsStore } from '../player/lyricsStore';
import { clearMvSkipClientCache, primeMvSkipClientCache } from '../player/mvSkipStore';
import { SyncedLyricsView } from './SyncedLyricsView';

let host: HTMLDivElement;
let root: Root;
let scrollTo: Mock<(...args: unknown[]) => void>;

const syncedLines = [
  { time: 0, text: 'Câu đầu' },
  { time: 10, text: 'Câu giữa' },
  { time: 20, text: 'Câu cuối' },
];
const localSyncedTrack = {
  id: 'test-track',
  title: 'Test Song',
  artist: 'Test Artist',
  lyricLines: syncedLines,
} as Track & { lyricLines: typeof syncedLines };

function render(position: number, selectedTrack: Track | null = localSyncedTrack) {
  act(() => root.render(createElement(SyncedLyricsView, { track: selectedTrack, position, duration: 180 })));
}
function container() {
  return host.querySelector('.synced-lyrics-container')!;
}
function resume() {
  return [...host.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === 'Về câu đang hát' || b.textContent?.includes('Đồng bộ'),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  lyricsStore.clearCache();
  clearMvSkipClientCache();
  mocks.seek.mockReset();
  mocks.reducedMotion = false;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: mocks.reducedMotion, addEventListener() {}, removeEventListener() {} })),
  );
  scrollTo = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation((...args: unknown[]) => {
    scrollTo(...args);
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('lyric-line') ? [...this.parentElement!.children].indexOf(this) * 100 : 0;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  lyricsStore.clearCache();
  clearMvSkipClientCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('auto-fetches LRCLIB on mount with .sw-skeleton loading, no Minh họa fake text, and supports retry + ±0.5s offset', async () => {
  let attempt = 0;
  let resolveFetch!: (value: unknown) => void;
  const fetchMock = vi.fn((input: string) => {
    const url = new URL(input);
    if (attempt === 0 && url.pathname === '/api/get') {
      attempt = 1;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    }
    if (attempt === 1 && url.pathname === '/api/search') {
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    }
    if (url.pathname === '/api/get') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          duration: 180,
          syncedLyrics: '[00:02.00] Dòng một\n[00:10.00] Dòng hai',
        }),
      });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => [] });
  });
  vi.stubGlobal('fetch', fetchMock);

  const remoteTrack = {
    id: 'remote-track-1',
    title: 'Nàng Thơ (Official MV)',
    artist: 'Hoàng Dũng',
    duration_ms: 180000,
  } as Track;

  // 1. Mount triggers auto-fetch and shows .sw-skeleton (never "Minh họa" or fake lyrics)
  render(0, remoteTrack);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(host.querySelectorAll('.sw-skeleton').length).toBeGreaterThanOrEqual(6);
  expect(host.textContent).not.toContain('Minh họa');
  expect(host.textContent).not.toContain('Giai điệu mở đầu');

  // 2. First attempt fails/404 -> shows clean Empty State + "Thử tìm lại"
  await act(async () => {
    resolveFetch({ ok: false, status: 404, json: async () => null });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(host.textContent).toContain('Chưa tìm thấy lời cho bài hát này');
  const retryBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Thử tìm lại'))!;
  expect(retryBtn).toBeDefined();

  // 3. Clicking "Thử tìm lại" fetches LRCLIB and renders synced lyrics + ±0.5s offset controls
  await act(async () => {
    attempt = 2;
    retryBtn.click();
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(host.querySelector('.synced-lyrics-source')?.textContent).toBe('LRCLIB');
  expect(host.textContent).toContain('Dòng một');

  // Offset ±0.5s nudges active line matching and seek target
  render(9.6, remoteTrack);
  expect(host.querySelectorAll('.lyric-line')[0]?.classList.contains('is-active')).toBe(true);

  const plusBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Tăng lời 0.5 giây"]')!;
  const resetBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Đặt lại độ lệch nhịp về 0 giây"]')!;
  expect(resetBtn.textContent).toBe('0.0s');

  act(() => plusBtn.click());
  expect(resetBtn.textContent).toBe('+0.5s');
  // effectiveTime = 9.6 + 0.5 = 10.1 -> line 2 ("Dòng hai" at 10.0s) becomes active!
  expect(host.querySelectorAll('.lyric-line')[1]?.classList.contains('is-active')).toBe(true);

  // Clicking line 2 seeks to Math.max(0, 10 - 0.5) = 9.5
  act(() => {
    (host.querySelectorAll('.lyric-line')[1] as HTMLElement).click();
  });
  expect(mocks.seek).toHaveBeenCalledWith(9.5);

  act(() => resetBtn.click());
  expect(resetBtn.textContent).toBe('0.0s');
});

it('pauses auto-scroll for 4500ms on manual scroll, then resumes automatically or on button click without seeking', () => {
  render(10);
  act(() => container().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 })));
  expect(resume()).toBeDefined();
  scrollTo.mockClear();

  // Within 4500ms window: auto-scroll stays paused
  act(() => vi.advanceTimersByTime(3000));
  render(20);
  expect(scrollTo).not.toHaveBeenCalled();
  expect(resume()).toBeDefined();

  // Explicit click resumes immediately without seeking
  act(() => resume()!.click());
  expect(resume()).toBeUndefined();
  expect(scrollTo).toHaveBeenCalled();
  expect(mocks.seek).not.toHaveBeenCalled();

  // Also auto-resumes after 4500ms elapses
  act(() => container().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 })));
  expect(resume()).toBeDefined();
  scrollTo.mockClear();
  act(() => vi.advanceTimersByTime(4500));
  expect(resume()).toBeUndefined();
  expect(scrollTo).toHaveBeenCalled();
});

it('does not treat scroll events from its own auto-scroll as manual reading', () => {
  render(10);
  scrollTo.mockClear();
  act(() => container().dispatchEvent(new Event('scroll')));
  render(20);
  expect(resume()).toBeUndefined();
  expect(scrollTo).toHaveBeenCalled();
});

it('uses immediate scrolling for reduced motion and resets manual mode on track change', () => {
  mocks.reducedMotion = true;
  render(10);
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }));
  act(() => container().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })));
  expect(resume()).toBeDefined();
  render(20, { ...localSyncedTrack, id: 'next-track' });
  expect(resume()).toBeUndefined();
  expect(mocks.seek).not.toHaveBeenCalled();
});

it('allows keyboard seeking without toggling playback', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => line.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(mocks.seek).toHaveBeenCalledExactlyOnceWith(10);
});

it('cancels lyric seeking after an 8px drag even if the finger returns to its origin', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => {
    line.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20 }),
    );
    line.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 29 }),
    );
    line.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20 }),
    );
    line.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    line.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(mocks.seek).not.toHaveBeenCalled();
  expect(resume()).toBeDefined();
});

it('keeps a short tap seekable but ignores pointercancel', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => {
    line.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20 }),
    );
    line.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    line.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(mocks.seek).toHaveBeenCalledExactlyOnceWith(10);
  mocks.seek.mockClear();
  act(() => {
    line.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, isPrimary: true }));
    line.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 2, isPrimary: true }));
    line.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(mocks.seek).not.toHaveBeenCalled();
});

it('auto-shifts Studio LRC by -introEnd (+0.10s perceptual lead) for longer YouTube MVs and stacks with manual offset', async () => {
  const mvVideoId = 'zepHPnUDROE';
  // 15s non-music intro skit cached in mvSkipStore
  primeMvSkipClientCache(mvVideoId, [[0, 15]]);

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        trackName: 'Từng Quen',
        artistName: 'Wren Evans',
        duration: 200, // Studio LRC is 200s while MV is 220s (diff 20s > 3.5s, 220 - 200 = 20 >= 15 - 3)
        syncedLyrics: '[00:10.00] Câu hát mở màn sau intro\n[00:25.00] Câu hát tiếp theo',
      }),
    })),
  );

  const mvTrack = {
    id: `yt-${mvVideoId}`,
    provider: 'youtube',
    youtube_id: mvVideoId,
    title: 'Từng Quen (Official MV)',
    artist: 'Wren Evans',
    duration_ms: 220000,
  } as Track;

  // During the 15s MV intro skit (position = 12s): Studio [00:10.00] MUST NOT highlight early!
  await act(async () => {
    root.render(createElement(SyncedLyricsView, { track: mvTrack, position: 12, duration: 220 }));
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(host.querySelectorAll('.lyric-line.is-active')).toHaveLength(0);

  // At MV position = 24.92s (15s intro + 9.92s + 0.10s perceptual lead = 10.02s >= 10.00s): line 0 lights up on beat!
  act(() => {
    root.render(createElement(SyncedLyricsView, { track: mvTrack, position: 24.92, duration: 220 }));
  });
  expect(host.querySelectorAll('.lyric-line')[0]?.classList.contains('is-active')).toBe(true);

  // Manual +0.5s offset stacks cleanly on top of autoShift (-15s) -> totalOffsetSec = -14.5s
  const plusBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Tăng lời 0.5 giây"]')!;
  act(() => plusBtn.click());

  // Clicking line 0 ([00:10.00]) seeks to 10.0 - (-14.5) = 24.5s in the MV!
  act(() => {
    (host.querySelectorAll('.lyric-line')[0] as HTMLElement).click();
  });
  expect(mocks.seek).toHaveBeenCalledWith(24.5);
});
