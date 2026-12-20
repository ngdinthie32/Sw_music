// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { __setPlaybackProfileForTest } from '../config/playbackProfile';
import { player } from '../player/engine';
import { lyricsStore } from '../player/lyricsStore';
import { playbackProgressStore } from '../player/playbackProgressStore';
import { setUnifiedSearchAuthenticated } from './useUnifiedSearch';
import { SyncedLyricsView } from './SyncedLyricsView';
import { SPOTIFY_VPOP_HITS } from '../data/curatedTracks';

function LocationProbe({ onChange }: { onChange: (loc: { pathname: string; search: string; state: unknown }) => void }) {
  const location = useLocation();
  onChange({ pathname: location.pathname, search: location.search, state: location.state });
  return null;
}

describe('Batch 8D — Dual Playback Profiles (public-3a vs personal-3p1) & 5 Guest Lock Gates', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    __setPlaybackProfileForTest(null);
    setUnifiedSearchAuthenticated(false);
    lyricsStore.setAuthenticated(false);
    lyricsStore.clearCache();
    playbackProgressStore.reset();
    player.clear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    __setPlaybackProfileForTest(null);
    setUnifiedSearchAuthenticated(false);
    lyricsStore.setAuthenticated(false);
    lyricsStore.clearCache();
    playbackProgressStore.reset();
    player.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function flushLazy(predicate: () => boolean, timeoutMs = 2500): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await act(async () => {
        await vi.dynamicImportSettled();
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
  }

  it('Profile public-3a (default): allows Guests to play YouTube in visible section.youtube-player, skips SponsorBlock fetch, and hides MV Auto-Skip setting', async () => {
    __setPlaybackProfileForTest({
      id: 'public-3a',
      requireAuthForPlayback: false,
      youtubeAudioOnly: false,
      enableMvAutoSkip: false,
      allowGuestOnlineSearch: true,
    });
    const calledUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        calledUrls.push(url);
        return new Response(JSON.stringify({ user: null, favorites: [], albums: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, opts: { events: { onReady?: (e: { target: any }) => void } }) {
          const mockTarget = {
            playVideo: vi.fn(),
            pauseVideo: vi.fn(),
            loadVideoById: vi.fn(),
            destroy: vi.fn(),
            seekTo: vi.fn(),
            getPlayerState: () => 1,
            getDuration: () => 210,
            getCurrentTime: () => 5,
            getVolume: () => 100,
            isMuted: () => false,
            setVolume: vi.fn(),
            mute: vi.fn(),
            unMute: vi.fn(),
          };
          queueMicrotask(() => opts.events.onReady?.({ target: mockTarget }));
          return mockTarget;
        }
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>,
      );
    });

    const firstPlayCard = container.querySelector<HTMLButtonElement>('.discovery-track-card')!;
    expect(firstPlayCard).not.toBeNull();
    await act(async () => {
      firstPlayCard.click();
    });

    // Public Mode 3A renders visible section.youtube-player (NOT hidden .youtube-audio-engine) and makes 0 skip-segments calls
    expect(container.querySelector('section.youtube-player')).not.toBeNull();
    expect(container.querySelector('.youtube-audio-engine')).toBeNull();
    expect(calledUrls.some((u) => u.includes('/api/youtube/skip-segments'))).toBe(false);

    // Navigate to /settings -> MV Auto-Skip checkbox is hidden when enableMvAutoSkip === false
    const settingsLink = container.querySelector<HTMLAnchorElement>('a[href="/settings"]')!;
    await act(async () => settingsLink.click());
    await flushLazy(() => Boolean(container.querySelector('.settings-panel')));
    expect(container.textContent).not.toContain('Tự động bỏ đoạn dạo/kết thừa trên MV');
  });

  it('Profile personal-3p1: waits for sessionLoading on ?play=...&t=..., plays without kicking signed-in user, and redirects Guest preserving state.from', async () => {
    __setPlaybackProfileForTest({
      id: 'personal-3p1',
      requireAuthForPlayback: true,
      youtubeAudioOnly: true,
      enableMvAutoSkip: true,
      allowGuestOnlineSearch: false,
    });

    // 1. Signed-in user with delayed /api/auth/me hydration MUST NOT be kicked to /login
    let resolveAuthMe!: (res: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/auth/session')) {
          return new Promise<Response>((resolve) => {
            resolveAuthMe = resolve;
          });
        }
        return Promise.resolve(
          new Response(JSON.stringify({ favorites: [], tracks: [], segments: [], ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );

    const seekSpy = vi.fn();
    let ytEvents: any;
    const ytTarget = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      loadVideoById: vi.fn(),
      destroy: vi.fn(),
      seekTo: seekSpy,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => 0,
      getVolume: () => 100,
      isMuted: () => false,
      setVolume: vi.fn(),
      mute: vi.fn(),
      unMute: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, opts: { events: any }) {
          ytEvents = opts.events;
          return ytTarget;
        }
      },
    });

    let lastLoc = { pathname: '/', search: '', state: null as unknown };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM&t=42']}>
          <LocationProbe onChange={(loc) => { lastLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });

    // While sessionLoading === true, user stays on /?play=yt-sxQCA_k_PcM&t=42 (NOT redirected to /login)
    expect(lastLoc.pathname).toBe('/');
    expect(lastLoc.search).toContain('play=yt-sxQCA_k_PcM');
    expect(container.querySelector('.youtube-audio-engine')).toBeNull();

    // Finish /api/account/me hydration with authenticated user -> plays in .youtube-audio-engine and seeks to 42s!
    await act(async () => {
      resolveAuthMe(
        new Response(
          JSON.stringify({
            user: { id: 'usr_personal', email: 'me@swmusic.local', displayName: 'Chủ nhân' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.youtube-audio-engine')));
    expect(lastLoc.pathname).toBe('/');
    expect(container.querySelector('.youtube-audio-engine')).not.toBeNull();
    await act(async () => {
      ytEvents?.onReady?.({ target: ytTarget });
      ytEvents?.onStateChange?.({ target: ytTarget, data: 1 });
    });
    expect(seekSpy).toHaveBeenCalledWith(42, true);

    // 2. Unauthenticated Guest hitting /?play=yt-sxQCA_k_PcM&t=42 redirects cleanly to /login with state.from preserved
    act(() => root.unmount());
    root = createRoot(container);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ user: null, favorites: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM&t=42']}>
          <LocationProbe onChange={(loc) => { lastLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => lastLoc.pathname === '/login');
    expect(lastLoc.pathname).toBe('/login');
    expect(lastLoc.state).toEqual({ from: '/?play=yt-sxQCA_k_PcM&t=42' });
    expect(container.querySelector('.youtube-audio-engine, section.youtube-player')).toBeNull();
  });

  it('Profile personal-3p1: blocks Guest playback, 401 search/radar storms, /karaoke, lrclib.net, and Live Jam, and stops playback cleanly on logout', async () => {
    __setPlaybackProfileForTest({
      id: 'personal-3p1',
      requireAuthForPlayback: true,
      youtubeAudioOnly: true,
      enableMvAutoSkip: true,
      allowGuestOnlineSearch: false,
    });

    // Seed Guest listening history & stale Jam sessionStorage to ensure zero 401 requests fire
    const seedTrack = SPOTIFY_VPOP_HITS.tracks[0];
    window.localStorage.setItem('swmusic.recently_played.guest', JSON.stringify([seedTrack]));
    window.sessionStorage.setItem(
      'sw_jam_session_v1',
      JSON.stringify({
        roomCode: '482-916',
        participantId: 'p_stale',
        participantToken: 'tok_stale',
        hostToken: null,
        guestName: 'Guest',
      }),
    );

    const networkUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        networkUrls.push(url);
        return new Response(JSON.stringify({ user: null, favorites: [], albums: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    // Gate 4b: SyncedLyricsView as Guest renders auth prompt and makes ZERO lrclib.net requests
    await act(async () => {
      root.render(<SyncedLyricsView track={seedTrack} />);
    });
    expect(container.querySelector('[data-testid="lyrics-auth-gate"]')).not.toBeNull();
    expect(networkUrls.some((u) => u.includes('lrclib.net'))).toBe(false);

    act(() => root.unmount());
    root = createRoot(container);
    networkUrls.length = 0;

    // Mount full App on /search?q=Hoàng Dũng as Guest -> returns curated static results, shows hint, ZERO /api/youtube/search or /api/jam/* or /api/recommendations/artist-radar calls
    let lastLoc = { pathname: '/search', search: '?q=Ho%C3%A0ng%20D%C5%A9ng', state: null as unknown };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/search?q=Ho%C3%A0ng%20D%C5%A9ng']}>
          <LocationProbe onChange={(loc) => { lastLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="search-guest-online-hint"]')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 320));
    });

    expect(container.querySelector('[data-testid="search-guest-online-hint"]')).not.toBeNull();
    expect(container.textContent).toContain('Hoàng Dũng');
    expect(networkUrls.some((u) => u.includes('/api/youtube/search'))).toBe(false);
    expect(networkUrls.some((u) => u.includes('/api/recommendations/artist-radar'))).toBe(false);
    expect(networkUrls.some((u) => u.includes('/api/jam'))).toBe(false);
    expect(window.sessionStorage.getItem('sw_jam_session_v1')).toBeNull();

    // Clicking a song row as Guest triggers central playback gate -> toast + redirect to /login
    const firstSongRowBtn = container.querySelector<HTMLButtonElement>('.sr-song-row .cp-row-btn')!;
    expect(firstSongRowBtn).not.toBeNull();
    await act(async () => firstSongRowBtn.click());
    await flushLazy(() => lastLoc.pathname === '/login');
    expect(lastLoc.pathname).toBe('/login');
    expect(container.querySelector('.youtube-audio-engine, section.youtube-player')).toBeNull();

    // Gate 4a & Gate 5: Guest visiting /karaoke sees karaoke-auth-gate; opening JamPanel shows jam-auth-gate
    act(() => root.unmount());
    root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/karaoke']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="karaoke-auth-gate"]')));
    const karaokeGate = container.querySelector('[data-testid="karaoke-auth-gate"]');
    expect(karaokeGate).not.toBeNull();
    expect(karaokeGate?.querySelector('.state-desc')?.textContent?.trim()).toBe(
      'Đăng nhập để mở phòng thu Karaoke chỉnh tone thời gian thực (-6..+6 bán cung), giảm giọng hát và lời bài hát đồng bộ.',
    );
    expect(container.querySelector('.ks-root')).toBeNull();

    const jamToggleBtn = container.querySelector<HTMLButtonElement>('.player-jam-toggle, button[aria-label*="Nghe chung"]')!;
    if (jamToggleBtn) {
      await act(async () => jamToggleBtn.click());
      await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-auth-gate"]')));
      expect(container.querySelector('[data-testid="jam-auth-gate"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="jam-create-btn"]')).toBeNull();
      expect(container.querySelector('[data-testid="jam-join-btn"]')).toBeNull();
    }

    // Gate 2: Authenticated user playing music -> clicking Logout on /account clears YouTube, native player, and Jam state
    act(() => root.unmount());
    root = createRoot(container);

    let signedIn = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/logout') && init?.method === 'POST') {
          signedIn = false;
          return new Response(null, { status: 204 });
        }
        return new Response(
          JSON.stringify({
            user: signedIn ? { id: 'usr_logout_8d', email: 'out@swmusic.local', displayName: 'Tester 8D' } : null,
            favorites: [],
            tracks: [],
            segments: [],
            ok: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    vi.stubGlobal('YT', {
      Player: class {
        destroy = vi.fn();
        pauseVideo = vi.fn();
        playVideo = vi.fn();
        loadVideoById = vi.fn();
        getPlayerState = () => 1;
        getDuration = () => 200;
        getCurrentTime = () => 10;
        getVolume = () => 100;
        isMuted = () => false;
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.account-trigger')));

    const card = container.querySelector<HTMLButtonElement>('.discovery-track-card')!;
    await act(async () => card.click());
    expect(container.querySelector('.youtube-audio-engine')).not.toBeNull();

    const accountLink = container.querySelector<HTMLAnchorElement>('.topbar .account-trigger')!;
    await act(async () => accountLink.click());
    await flushLazy(() => Boolean(container.querySelector('.account-page')));

    const logoutBtn = [...container.querySelectorAll<HTMLButtonElement>('.account-page button')].find((btn) =>
      btn.textContent?.includes('Đăng xuất'),
    )!;
    expect(logoutBtn).not.toBeUndefined();
    await act(async () => logoutBtn.click());

    expect(container.querySelector('.youtube-audio-engine')).toBeNull();
    expect(player.getSnapshot().track).toBeNull();
  });
});
