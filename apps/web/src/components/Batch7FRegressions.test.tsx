// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import App from '../App';
import { player } from '../player/engine';
import {
  computeTargetPositionSec,
  stampJamSnapshot,
  type JamRoomSnapshot,
} from '../player/jamClient';
import { lyricsStore } from '../player/lyricsStore';
import {
  clearMvSkipClientCache,
  computeMvIntroAutoShift,
  resolveEffectiveOutroStart,
} from '../player/mvSkipStore';
import { computePersonalizedRecommendations } from '../player/personalRecommender';
import { playbackProgressStore } from '../player/playbackProgressStore';
import { DocumentPipPlayer } from './DocumentPipPlayer';
import { YouTubeEmbedPlayer, type YouTubeControls, type YouTubePlayback } from './YouTubeEmbedPlayer';

function LocationProbe({ onChange }: { onChange: (loc: { pathname: string; search: string }) => void }) {
  const location = useLocation();
  onChange({ pathname: location.pathname, search: location.search });
  return null;
}

async function flushLazy(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    await act(async () => {
      await vi.dynamicImportSettled();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    if (predicate()) return;
    if (Date.now() >= deadline) {
      throw new Error(`flushLazy timed out after ${timeoutMs}ms`);
    }
  }
}

describe('Batch 7F Regressions — Cross-Group Queue Reorder, YouTube continuousRef, Favorites Deep-Link Hydration, Jam Clock Skew, 60fps rAF Interpolator & Zero-Rerender PiP', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await Promise.all([
      import('./AlbumDetailView'),
      import('./QueuePanel'),
      import('./DocumentPipPlayer'),
    ]);
  });

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    localStorage.clear();
    sessionStorage.clear();
    clearMvSkipClientCache();
    player.clear();
    playbackProgressStore.reset();
    lyricsStore.clearCache();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 900px') || query.includes('hover: hover') || query.includes('pointer: fine'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => {
      playbackProgressStore.reset();
      root.unmount();
    });
    container.remove();
    delete (window as unknown as Record<string, unknown>).YT;
    vi.restoreAllMocks();
  });

  it('1) computeTargetPositionSec & stampJamSnapshot compensate accurately for positive and negative Host/Client clock skew', () => {
    const serverTimeMs = 1_700_050_000;
    const baseRoom: JamRoomSnapshot = {
      code: '482-916',
      hostParticipantId: 'host-1',
      hostName: 'Host',
      track: null,
      playing: true,
      basePositionSec: 30,
      serverTimeMs,
      upcoming: [],
      pendingRequests: [],
      members: [],
      createdAtMs: serverTimeMs,
      updatedAtMs: serverTimeMs,
    };

    // Case A: Client clock is 45 seconds BEHIND server (received at local 1_700_005_000, evaluated 2.5s later at 1_700_007_500)
    const stampedBehind = stampJamSnapshot({ ...baseRoom }, 1_700_005_000);
    expect(Object.keys(stampedBehind)).toEqual(Object.keys(baseRoom)); // No extra enumerable keys
    expect(computeTargetPositionSec(stampedBehind, 1_700_007_500)).toBeCloseTo(32.5, 3);

    // Case B: Client clock is 45 seconds AHEAD of server (received at local 1_700_095_000, evaluated 1.25s later at 1_700_096_250)
    const stampedAhead = stampJamSnapshot({ ...baseRoom }, 1_700_095_000);
    expect(computeTargetPositionSec(stampedAhead, 1_700_096_250)).toBeCloseTo(31.25, 3);

    // Case C: Explicit clockOffsetMs parameter (+20_000ms ahead -> local receive = server + 20_000)
    expect(computeTargetPositionSec(baseRoom, serverTimeMs + 20_000 + 3_000, 20_000)).toBeCloseTo(33, 3);
  });

  it('2) YouTubeEmbedPlayer restores continuousRef on switchSelection after syncQueue({ skipRefill: true })', async () => {
    const mockPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 200,
      getCurrentTime: () => 5,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };

    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: mockPlayer }));
          return mockPlayer;
        }
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

    const controlsRef = { current: null as YouTubeControls | null };
    const latestPlayback: Partial<YouTubePlayback> = {};
    const pool = [
      { id: 'sxQCA_k_PcM', title: 'Song 1', artist: 'Artist 1' },
      { id: 'zepHPnUDROE', title: 'Song 2', artist: 'Artist 2' },
      { id: 'UqyT8IEBkvY', title: 'Song 3', artist: 'Artist 3' },
      { id: 'kJQP7kiw5Fk', title: 'Song 4', artist: 'Artist 4' },
    ];

    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          audioOnly={true}
          selection={{ ...pool[0], queue: [pool[0]], playRequestId: 1 }}
          onClose={vi.fn()}
          queueOpen={false}
          autoplayPool={pool}
          continuous={true}
          onPlayback={(patch) => Object.assign(latestPlayback, patch)}
          controls={controlsRef}
        />,
      );
    });
    await flushLazy(() => controlsRef.current !== null);

    // syncQueue with skipRefill: true temporarily disables continuousRef
    act(() => {
      controlsRef.current!.syncQueue!([pool[0]], { skipRefill: true });
    });
    expect(latestPlayback.canContinue).toBe(false);

    // Switching to a new selection with externalContinuous=true MUST restore continuousRef & refill autoplay queue!
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          audioOnly={true}
          selection={{ ...pool[1], queue: [pool[1]], playRequestId: 2 }}
          onClose={vi.fn()}
          queueOpen={false}
          autoplayPool={pool}
          continuous={true}
          onPlayback={(patch) => Object.assign(latestPlayback, patch)}
          controls={controlsRef}
        />,
      );
    });

    expect(latestPlayback.canContinue).toBe(true);
    expect((latestPlayback.queue?.length ?? 0)).toBeGreaterThan(1);
  });

  it('3) reorderQueuedTrack updates manual & fromCollection flags across group boundaries so dragged tracks stay in target group', async () => {
    const mockPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 210,
      getCurrentTime: () => 4,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: mockPlayer }));
          return mockPlayer;
        }
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/auth/session')) return Response.json({ user: null });
        return Response.json({ ok: true, segments: [] });
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/album/album_citopia']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.btn-hero-play')));

    // Play album -> creates collection queue (fromCollection: true)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.btn-hero-play')!.click();
    });

    // Add a track via ".track-action-btn" on row 4 so there is both a Manual group (index 0) and Collection group (index >= 1)
    const addQueueBtns = container.querySelectorAll<HTMLButtonElement>('.album-tracks .track-action-btn');
    expect(addQueueBtns.length).toBeGreaterThan(4);
    await act(async () => {
      addQueueBtns[3]!.click();
    });

    // Open Queue panel and inspect upcoming sections
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.player-queue-toggle')!.click();
    });
    await flushLazy(() => container.querySelectorAll('#playback-queue .sp-list .sp-row').length >= 4);

    expect(container.querySelector('#playback-queue .sp-subsection-label.is-pinned')?.textContent).toContain('(1)');
    expect(container.querySelector('#playback-queue .sp-subsection-label.is-collection')?.textContent).toContain('CITOPIA');

    const createMockDataTransfer = () => {
      const store = new Map<string, string>();
      return {
        effectAllowed: 'all',
        dropEffect: 'move',
        setData: (k: string, v: string) => store.set(k, v),
        getData: (k: string) => store.get(k) ?? '',
      };
    };

    // Drag manual row 0 across boundary into collection row 3 -> manual flag clears & fromCollection becomes true!
    const rowsBefore = container.querySelectorAll<HTMLDivElement>('#playback-queue .sp-list .sp-row');
    const draggedManualTitle = rowsBefore[0]!.querySelector('.sp-title')?.textContent;
    expect(draggedManualTitle).toBeTruthy();
    expect(rowsBefore[0]!.querySelector('.sp-badge-next')).not.toBeNull();

    const dt1 = createMockDataTransfer();
    await act(async () => {
      const ds = new Event('dragstart', { bubbles: true, cancelable: true });
      Object.defineProperty(ds, 'dataTransfer', { value: dt1 });
      rowsBefore[0]!.dispatchEvent(ds);

      const dover = new Event('dragover', { bubbles: true, cancelable: true });
      Object.defineProperty(dover, 'dataTransfer', { value: dt1 });
      rowsBefore[3]!.dispatchEvent(dover);

      const drop = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dt1 });
      rowsBefore[3]!.dispatchEvent(drop);

      rowsBefore[0]!.dispatchEvent(new Event('dragend', { bubbles: true }));
    });

    // Manual group disappears completely and dragged track stays at index 3 inside Collection group (no snap-back!)
    expect(container.querySelector('#playback-queue .sp-subsection-label.is-pinned')).toBeNull();
    const rowsAfterDown = container.querySelectorAll<HTMLDivElement>('#playback-queue .sp-list .sp-row');
    expect(rowsAfterDown[3]!.querySelector('.sp-title')?.textContent).toBe(draggedManualTitle);
    expect(rowsAfterDown[3]!.querySelector('.sp-badge-next')).toBeNull();

    // Reverse direction: pin 1 track manually, then drag a collection track UP onto manual row 0 -> joins Manual group (2)!
    await act(async () => {
      addQueueBtns[4]!.click();
    });
    expect(container.querySelector('#playback-queue .sp-subsection-label.is-pinned')?.textContent).toContain('(1)');

    const rowsBeforeUp = container.querySelectorAll<HTMLDivElement>('#playback-queue .sp-list .sp-row');
    const draggedColTitle = rowsBeforeUp[2]!.querySelector('.sp-title')?.textContent;
    const dt2 = createMockDataTransfer();
    await act(async () => {
      const ds = new Event('dragstart', { bubbles: true, cancelable: true });
      Object.defineProperty(ds, 'dataTransfer', { value: dt2 });
      rowsBeforeUp[2]!.dispatchEvent(ds);

      const dover = new Event('dragover', { bubbles: true, cancelable: true });
      Object.defineProperty(dover, 'dataTransfer', { value: dt2 });
      rowsBeforeUp[0]!.dispatchEvent(dover);

      const drop = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(drop, 'dataTransfer', { value: dt2 });
      rowsBeforeUp[0]!.dispatchEvent(drop);

      rowsBeforeUp[2]!.dispatchEvent(new Event('dragend', { bubbles: true }));
    });

    expect(container.querySelector('#playback-queue .sp-subsection-label.is-pinned')?.textContent).toContain('(2)');
    const rowsAfterUp = container.querySelectorAll<HTMLDivElement>('#playback-queue .sp-list .sp-row');
    expect(rowsAfterUp[0]!.querySelector('.sp-title')?.textContent).toBe(draggedColTitle);
    expect(rowsAfterUp[0]!.querySelector('.sp-badge-next')).not.toBeNull();

    // Also unit-verify mvSkipStore Tier 3 clean master audio protection & tightened computeMvIntroAutoShift
    expect(
      resolveEffectiveOutroStart([], 200, null, null, {
        title: 'Anh Là Thằng Tồi (Official Audio)',
        artist: 'Phùng Khánh Linh - Topic',
      }),
    ).toBeNull();
    expect(
      resolveEffectiveOutroStart([], 200, null, null, {
        title: 'Anh Là Thằng Tồi (Official MV)',
        artist: 'Phùng Khánh Linh',
      }),
    ).toBe(198.2);

    // Video with 15s intro + 35s outro where LRC (215s) ALREADY includes intro -> delta (35s) != 15+35 (50s) -> 0 shift!
    expect(computeMvIntroAutoShift(15, 215, 250, 215)).toBe(0);
    // Video with 15s intro + 35s outro where Studio LRC is 200s -> delta (50s) == 15+35 (50s) -> -15s shift!
    expect(computeMvIntroAutoShift(15, 200, 250, 215)).toBe(-15);

    // Verify personalRecommender excludeTrackIds normalizes across id / yt-<id> / <id>
    const rec = computePersonalizedRecommendations({
      user: { id: 'u-rec', email: 'rec@swmusic.local', displayName: 'Rec User' },
      favorites: [],
      recentPlayed: [],
      excludeTrackIds: ['yt-sxQCA_k_PcM'],
      seed: 1,
    });
    expect(rec.madeForYouShelf).not.toBeNull();
    expect(
      rec.madeForYouShelf!.tracks.some((t) => t.youtube_id === 'sxQCA_k_PcM' || t.id === 'yt-sxQCA_k_PcM'),
    ).toBe(false);
  });

  it('4) Deep-Link waits for favoritesReady before resolving a favorite-only track and cleaning ?play= from URL', async () => {
    let resolveFavoritesFetch!: (res: Response) => void;
    const favTrack: Track = {
      id: 'jamendo:987654',
      provider: 'jamendo',
      title: 'Bài Hát Chỉ Có Trong Yêu Thích',
      artist: 'Nghệ Sĩ Indie',
      duration_ms: 192000,
      source_url: 'https://www.jamendo.com/track/987654',
      stream_url: 'https://prod-1.storage.jamendo.com/track/987654.mp3',
      artwork_url: 'https://usercontent.jamendo.com/albums/s1/987654/covers/1.600.jpg',
      streamable: true,
      analytics_allowed: false,
    };

    const loadSpy = vi.spyOn(player, 'load').mockResolvedValue(undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/auth/session')) {
          return Promise.resolve(
            Response.json({
              user: { id: 'u-deeplink', email: 'dl@swmusic.local', displayName: 'DeepLink User' },
            }),
          );
        }
        if (url.includes('/api/auth/favorites')) {
          return new Promise<Response>((resolve) => {
            resolveFavoritesFetch = resolve;
          });
        }
        return Promise.resolve(Response.json({}));
      }),
    );

    let currentLoc = { pathname: '/', search: '?play=jamendo%3A987654' };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=jamendo%3A987654']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });

    // Wait until session has loaded and favorites fetch is pending (favoritesHydrating === true)
    await flushLazy(() => typeof resolveFavoritesFetch === 'function');

    // URL MUST NOT be stripped prematurely while favoritesHydrating is still true!
    expect(currentLoc.search).toContain('play=');
    expect(loadSpy).not.toHaveBeenCalled();

    // Complete favorites hydration -> Deep-Link immediately resolves favTrack, starts playback, and cleans URL!
    await act(async () => {
      resolveFavoritesFetch(Response.json({ tracks: [favTrack] }));
    });
    await flushLazy(() => currentLoc.search === '');

    expect(currentLoc.search).toBe('');
    expect(loadSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'jamendo:987654', title: 'Bài Hát Chỉ Có Trong Yêu Thích' }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('5) playbackProgressStore interpolates smoothly via rAF (capped at +0.85s, disabled in IS_REACT_ACT_ENVIRONMENT by default) and DocumentPipPlayer does not re-render body/queue on position ticks', () => {
    // Part A: rAF interpolator guard & +0.85s ceiling
    let scheduledRaf: FrameRequestCallback | null = null;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      scheduledRaf = cb;
      return 77;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      scheduledRaf = null;
    });

    let nowPerf = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowPerf);

    const unsub = playbackProgressStore.subscribe(() => {});

    // Default IS_REACT_ACT_ENVIRONMENT = true -> rAF loop MUST NOT start unless explicitly opted in
    playbackProgressStore.setProgress({ position: 10, duration: 100 });
    playbackProgressStore.setInterpolating(true);
    expect(rafSpy).not.toHaveBeenCalled();

    // Opt-in for unit testing -> rAF loop advances smoothly and clamps at anchorPosSec + 0.85s
    playbackProgressStore.setInterpolating(true, { allowInActEnv: true });
    expect(scheduledRaf).not.toBeNull();

    nowPerf = 1_300; // +0.30s
    const tick1 = scheduledRaf as FrameRequestCallback | null;
    if (tick1) tick1(nowPerf);
    expect(playbackProgressStore.getSnapshot().position).toBeCloseTo(10.3, 2);

    nowPerf = 3_500; // +2.50s without new player sample -> capped strictly at 10 + 0.85 = 10.85s!
    const tick2 = scheduledRaf as FrameRequestCallback | null;
    if (tick2) tick2(nowPerf);
    expect(playbackProgressStore.getSnapshot().position).toBeCloseTo(10.85, 2);

    // Pausing cancels rAF immediately
    playbackProgressStore.setInterpolating(false);
    expect(cafSpy).toHaveBeenCalledWith(77);
    unsub();
    playbackProgressStore.reset();
    rafSpy.mockRestore();
    cafSpy.mockRestore();

    // Part B: <DocumentPipPlayer /> zero body/queue re-renders when position ticks 20 times
    const pipDoc = document.implementation.createHTMLDocument('PiP Test');
    const fakePipWin = {
      document: pipDoc,
      closed: false,
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      navigator: { clipboard: { writeText: vi.fn() } },
    } as unknown as Window;

    const pipTrack: Track = {
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Anh Là Thằng Tồi',
      artist: 'Phùng Khánh Linh',
      duration_ms: 214000,
      source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
      artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    };

    let queueTitleAccessCount = 0;
    const instrumentedUpcomingTrack = new Proxy(
      { ...pipTrack, id: 'yt-zepHPnUDROE', youtube_id: 'zepHPnUDROE', title: 'Hôm Nay Tôi Buồn' },
      {
        get(target, prop, receiver) {
          if (prop === 'title') queueTitleAccessCount += 1;
          return Reflect.get(target, prop, receiver);
        },
      },
    );

    act(() => {
      playbackProgressStore.setProgress({ position: 5, duration: 214 });
      root.render(
        <DocumentPipPlayer
          pipWindow={fakePipWin}
          track={pipTrack}
          playing={true}
          liked={false}
          onTogglePlayback={vi.fn()}
          onSeek={vi.fn()}
          upcomingTracks={[{ id: 'q-1', track: instrumentedUpcomingTrack }]}
          onPageHide={vi.fn()}
        />,
      );
    });

    expect(pipDoc.body.querySelector('.sw-pip-time.is-pos')?.textContent).toBe('0:05');
    expect(queueTitleAccessCount).toBeGreaterThan(0);
    const initialQueueReads = queueTitleAccessCount;

    // Emit 20 high-frequency position ticks -> PipScrubDock updates time, while DocumentPipPlayer body & queue have 0 re-renders!
    for (let sec = 6; sec <= 25; sec++) {
      act(() => {
        playbackProgressStore.setProgress({ position: sec, duration: 214 });
      });
    }

    expect(pipDoc.body.querySelector('.sw-pip-time.is-pos')?.textContent).toBe('0:25');
    expect(queueTitleAccessCount).toBe(initialQueueReads);
  });
});
