// @vitest-environment happy-dom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import type { YouTubeControls } from '../components/YouTubeEmbedPlayer';
import type { ToastInput } from '../components/YouTubePlaylistsPage';
import { player } from '../player/engine';
import { JAM_SESSION_STORAGE_KEY } from '../player/jamClient';
import { playbackProgressStore } from '../player/playbackProgressStore';
import type { PendingSeekLock } from '../player/shareLinks';
import { useDeepLinkSync } from './useDeepLinkSync';
import { useLiveJamSession } from './useLiveJamSession';
import { usePlaybackQueue } from './usePlaybackQueue';
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_STORAGE_KEY,
  useSidebarLayout,
} from './useSidebarLayout';

describe('Extracted App Custom Hooks — Independent Contract Verification', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    localStorage.clear();
    sessionStorage.clear();
    player.clear();
    playbackProgressStore.reset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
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
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('useSidebarLayout manages LIFO desktop/mobile stacks, localStorage persistence, and >=284px / <230px snap thresholds', async () => {
    let latest!: ReturnType<typeof useSidebarLayout>;
    let appDiv: HTMLDivElement | null = null;

    function Probe() {
      const appRef = useRef<HTMLDivElement>(null);
      latest = useSidebarLayout({
        appRef,
        pathname: '/',
        search: '',
        isAuthScreen: false,
        paletteOpen: false,
        hasUser: false,
      });
      return (
        <div ref={(el) => { appRef.current = el; appDiv = el; }}>
          <div id="resizer" onPointerDown={latest.handleSidebarResizeStart} />
        </div>
      );
    }

    await act(async () => {
      root.render(<Probe />);
    });

    expect(latest.sidebarPrefs).toEqual({ mode: 'default', width: DEFAULT_SIDEBAR_WIDTH });

    // Desktop LIFO stack: NowPlaying -> Queue -> pop back to NowPlaying
    act(() => {
      latest.pushDesktopPanel('now-playing');
    });
    expect(latest.effectiveRightPanelMode).toBe('now-playing');
    expect(latest.canGoBackDesktopPanel).toBe(false);

    act(() => {
      latest.pushDesktopPanel('queue');
    });
    expect(latest.effectiveRightPanelMode).toBe('queue');
    expect(latest.canGoBackDesktopPanel).toBe(true);

    act(() => {
      latest.popDesktopPanel();
    });
    expect(latest.effectiveRightPanelMode).toBe('now-playing');

    // Mobile LIFO sheet stack: NowPlaying -> Lyrics -> Queue -> pop
    act(() => {
      latest.pushMobileSheet('now-playing');
      latest.pushMobileSheet('lyrics');
      latest.pushMobileSheet('queue');
    });
    expect(latest.mobileSheetStack).toEqual(['now-playing', 'lyrics', 'queue']);
    act(() => {
      latest.popMobileSheet();
    });
    expect(latest.mobileSheetStack).toEqual(['now-playing', 'lyrics']);

    // Pointer resize: drag to 340px -> clamps within [284, 420]; drag to 190px (< 230px) -> snaps to collapsed
    const resizer = container.querySelector<HTMLDivElement>('#resizer')!;
    act(() => {
      resizer.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 284, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 340 }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 340 }));
    });
    expect(latest.sidebarPrefs).toEqual({ mode: 'default', width: 340 });
    expect(JSON.parse(localStorage.getItem(SIDEBAR_STORAGE_KEY) || '{}')).toEqual({ mode: 'default', width: 340 });
    expect(appDiv!.getAttribute('data-resizing')).toBeNull();

    act(() => {
      resizer.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 340, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 190 }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 190 }));
    });
    expect(latest.sidebarPrefs).toEqual({ mode: 'collapsed', width: 340 });
  });

  it('usePlaybackQueue keeps playTrackRef stable, isolates recentPlayed across accounts, and syncs manual/fromCollection on reorder', async () => {
    const trackUserA: Track = {
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Anh Là Thằng Tồi',
      artist: 'Phùng Khánh Linh',
      duration_ms: 206000,
      source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
      artwork_url: null,
      streamable: false,
      analytics_allowed: false,
    };
    localStorage.setItem('swmusic.recently_played.user-a', JSON.stringify([trackUserA]));

    let latest!: ReturnType<typeof usePlaybackQueue>;
    const observedPlayTrackRefs = new Set<unknown>();
    const observedPlayTracks = new Set<unknown>();

    function QueueProbe({ userId }: { userId: string | null }) {
      const youtubeControlsRef = useRef<YouTubeControls | null>(null);
      const isJamListenerRef = useRef(false);
      const jamSyncDispatchingRef = useRef(false);
      const pendingSeekRef = useRef<PendingSeekLock | null>(null);
      const showToastRef = useRef<(n: ToastInput) => void>(() => {});
      latest = usePlaybackQueue({
        userId,
        favorites: [],
        audibleVolume: 1,
        youtubeControlsRef,
        isJamListenerRef,
        jamSyncDispatchingRef,
        pendingSeekRef,
        showToast: () => {},
        showToastRef,
      });
      observedPlayTrackRefs.add(latest.playTrackRef);
      observedPlayTracks.add(latest.playTrack);
      return null;
    }

    await act(async () => {
      root.render(<QueueProbe userId="user-a" />);
    });
    expect(latest.recentPlayed.map((t) => t.id)).toEqual(['yt-sxQCA_k_PcM']);

    // Switch account to user-b -> recentPlayed must immediately isolate and NOT leak user-a's history
    await act(async () => {
      root.render(<QueueProbe userId="user-b" />);
    });
    expect(latest.recentPlayed).toEqual([]);
    expect(observedPlayTrackRefs.size).toBe(1);
    expect(observedPlayTracks.size).toBe(1);

    // Cross-group reorderQueuedTrack updates manual & fromCollection flags cleanly
    act(() => {
      latest.openYouTube({
        id: 'lGutm8BT84Q',
        title: 'Track 1',
        artist: 'Phùng Khánh Linh',
        fromCollection: true,
        queue: [
          { id: 'lGutm8BT84Q', title: 'Track 1', artist: 'Phùng Khánh Linh', fromCollection: true },
          { id: '9RqYTF5M72c', title: 'Track 2', artist: 'Phùng Khánh Linh', fromCollection: true },
          { id: '2HKq70AdeKA', title: 'Track 3', artist: 'Phùng Khánh Linh', fromCollection: true },
        ],
        queueName: 'CITOPIA',
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: ['lGutm8BT84Q', '9RqYTF5M72c', '2HKq70AdeKA'],
      });
    });

    act(() => {
      latest.insertManualYouTubeVideo({ id: 'zepHPnUDROE', title: 'Manual Song', artist: 'Wren Evans', manual: true }, true);
    });
    expect(latest.activeUpcoming[0]?.manual).toBe(true);
    expect(latest.activeUpcoming[1]?.fromCollection).toBe(true);

    // Drag manual item (index 0) into collection item (index 2)
    act(() => {
      latest.reorderQueuedTrack(0, 2);
    });
    const moved = latest.activeUpcoming[2]!;
    expect(moved.track.youtube_id).toBe('zepHPnUDROE');
    expect(moved.manual).toBe(false);
    expect(moved.fromCollection).toBe(true);
  });

  it('useLiveJamSession handles 401/409 host errors, persists sessionStorage, and deduplicates reactions by id', async () => {
    class StubEventSource {
      static latest: StubEventSource | null = null;
      private handlers = new Map<string, Set<(ev: MessageEvent) => void>>();
      constructor(_url: string) {
        StubEventSource.latest = this;
      }
      addEventListener(type: string, cb: (ev: MessageEvent) => void) {
        if (!this.handlers.has(type)) this.handlers.set(type, new Set());
        this.handlers.get(type)!.add(cb);
      }
      removeEventListener(type: string, cb: (ev: MessageEvent) => void) {
        this.handlers.get(type)?.delete(cb);
      }
      emit(type: string, data: unknown) {
        const ev = new MessageEvent(type, { data: JSON.stringify(data) });
        this.handlers.get(type)?.forEach((cb) => cb(ev));
      }
      close() {}
    }
    vi.stubGlobal('EventSource', StubEventSource);

    let nextCreateStatus = 401;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/jam')) {
          if (nextCreateStatus === 401) {
            return { ok: false, status: 401, json: async () => ({ error: 'authentication_required' }) } as Response;
          }
          if (nextCreateStatus === 409) {
            return { ok: false, status: 409, json: async () => ({ error: 'host_room_limit_reached' }) } as Response;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              hostToken: 'host-tok',
              participantId: 'p-1',
              participantToken: 'part-tok',
              room: {
                code: '123-456',
                hostParticipantId: 'p-1',
                hostName: 'Host',
                track: null,
                playing: false,
                basePositionSec: 0,
                serverTimeMs: Date.now(),
                upcoming: [],
                pendingRequests: [],
                members: [],
                createdAtMs: Date.now(),
                updatedAtMs: Date.now(),
              },
            }),
          } as Response;
        }
        if (url.includes('/react')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              reaction: {
                id: 'rx-dup-1',
                kind: 'fire',
                participantId: 'p-1',
                displayName: 'Host',
                createdAtMs: Date.now(),
              },
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      }),
    );

    let jam!: ReturnType<typeof useLiveJamSession>;
    function JamProbe() {
      const navigate = useNavigate();
      const youtubeSelectionRef = useRef(null);
      const youtubePlaybackRef = useRef(null);
      const youtubeControlsRef = useRef<YouTubeControls | null>(null);
      const isJamListenerRef = useRef(false);
      const jamSyncDispatchingRef = useRef(false);
      const pendingSeekRef = useRef<PendingSeekLock | null>(null);
      const playTrackRef = useRef(() => {});
      jam = useLiveJamSession({
        user: { id: 'u1', displayName: 'Host', email: 'h@sw.local' },
        activeTrack: null,
        activePlaying: false,
        activeSeek: () => {},
        activeUpcoming: [],
        playerState: { track: null, playing: false, phase: 'idle' },
        youtubeSelection: null,
        youtubeSelectionRef,
        youtubePlayback: null,
        youtubePlaybackRef,
        youtubeControlsRef,
        isJamListenerRef,
        jamSyncDispatchingRef,
        pendingSeekRef,
        showToast: () => {},
        enrichTrackMeta: (t) => t,
        resolveAudio: () => undefined,
        openYouTube: () => {},
        playTrackRef,
        insertManualYouTubeVideo: () => false,
        updateQueue: () => {},
        handleQueuePlay: () => {},
        reorderQueuedTrack: () => {},
        removeQueuedTrack: () => {},
        pathname: '/',
        isMobileViewport: false,
        pushDesktopPanel: () => {},
        pushMobileSheet: () => {},
        navigate,
      });
      return null;
    }

    await act(async () => {
      root.render(
        <MemoryRouter>
          <JamProbe />
        </MemoryRouter>,
      );
    });

    await act(async () => {
      await jam.handleCreateJamRoom('Host');
    });
    expect(jam.jamError).toContain('Vui lòng đăng nhập');

    nextCreateStatus = 409;
    await act(async () => {
      await jam.handleCreateJamRoom('Host');
    });
    expect(jam.jamError).toContain('tối đa 1 phòng');

    nextCreateStatus = 200;
    await act(async () => {
      await jam.handleCreateJamRoom('Host');
    });
    expect(jam.jamError).toBeNull();
    expect(jam.isJamHost).toBe(true);
    expect(sessionStorage.getItem(JAM_SESSION_STORAGE_KEY)).toContain('123-456');

    await act(async () => {
      await jam.handleSendJamReaction('fire');
      StubEventSource.latest?.emit('reaction', {
        id: 'rx-dup-1',
        kind: 'fire',
        participantId: 'p-1',
        displayName: 'Host',
        createdAtMs: Date.now(),
      });
    });
    expect(jam.jamReactions).toHaveLength(1);
  });

  it('useDeepLinkSync resolves ?play=&t= immediately for curated YouTube tracks, cleans URL, and cancels pendingSeek on track switch', async () => {
    const openYouTubeSpy = vi.fn();
    const pendingSeekRef = { current: null as PendingSeekLock | null };
    let loc = { pathname: '/', search: '' };

    function DeepLinkProbe({ activeTrack }: { activeTrack: Track | null }) {
      const location = useLocation();
      const navigate = useNavigate();
      loc = { pathname: location.pathname, search: location.search };
      const youtubeControlsRef = useRef<YouTubeControls | null>(null);
      const youtubeQueueStateRef = useRef({ queue: [], index: 0 });
      const playTrackRef = useRef(() => {});

      useDeepLinkSync({
        pathname: location.pathname,
        search: location.search,
        navigate,
        sessionLoading: true,
        favoritesHydrating: true,
        localLibraryLoading: true,
        localTracks: [],
        favorites: [],
        recentPlayed: [],
        activeTrack,
        playerState: { track: null, playing: false, phase: 'idle' },
        youtubeSelection: null,
        youtubePlayback: null,
        youtubeControlsRef,
        youtubeQueueStateRef,
        setYoutubeSelection: () => {},
        setYoutubePlayback: () => {},
        pendingSeekRef,
        resolveAudio: () => undefined,
        openYouTube: openYouTubeSpy,
        playTrackRef,
      });
      return null;
    }

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM&t=48']}>
          <DeepLinkProbe activeTrack={null} />
        </MemoryRouter>,
      );
    });

    // Even while sessionLoading/favoritesHydrating/localLibraryLoading are true, static curated track plays immediately!
    expect(openYouTubeSpy).toHaveBeenCalledTimes(1);
    expect(loc.search).toBe('');
    expect(pendingSeekRef.current?.timeSec).toBe(48);

    // User switches to a different track before player becomes ready -> pendingSeekRef cancels cleanly
    const otherTrack: Track = {
      id: 'yt-zepHPnUDROE',
      provider: 'youtube',
      youtube_id: 'zepHPnUDROE',
      title: 'Từng Quen',
      artist: 'Wren Evans',
      duration_ms: 176000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: null,
      streamable: false,
      analytics_allowed: false,
    };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <DeepLinkProbe activeTrack={otherTrack} />
        </MemoryRouter>,
      );
    });
    expect(pendingSeekRef.current).toBeNull();
  });
});
