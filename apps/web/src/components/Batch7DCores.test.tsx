// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import { player } from '../player/engine';
import { lyricsStore } from '../player/lyricsStore';
import { playbackProgressStore } from '../player/playbackProgressStore';
import {
  isLiveVariantOnlineTrack,
  readRichRecentSearches,
  stripRedundantArtistPrefix,
} from './useUnifiedSearch';
import { preloadYouTubeIframeApi, YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';

function LocationProbe({ onChange }: { onChange: (loc: { pathname: string; search: string }) => void }) {
  const location = useLocation();
  onChange({ pathname: location.pathname, search: location.search });
  return null;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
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

const samplePngBytes = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0,
  0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1,
  13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('Batch 7D — /search Album CSS & Ranking, Artist Navigation, CinemaStage Scroll & F11, ShareStudio Footer & Mobile Audio', () => {
  let container: HTMLDivElement;
  let root: Root;
  let seekToSpy: ReturnType<typeof vi.fn>;
  let ytEvents: {
    onReady?: (e: { target: unknown }) => void;
    onStateChange?: (e: { target: unknown; data: number }) => void;
    onError?: (e: { target: unknown; data: number }) => void;
  };
  let defaultYtPlayer: Record<string, unknown>;

  beforeAll(async () => {
    await Promise.all([
      import('./SearchResultsPage'),
      import('./ArtistPage'),
      import('./CinemaStage'),
      import('./ShareStudioModal'),
      import('./JamPanel'),
    ]);
  });

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    localStorage.clear();
    sessionStorage.clear();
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

    seekToSpy = vi.fn();
    ytEvents = {};
    defaultYtPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: seekToSpy,
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => 12,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };

    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: typeof ytEvents }) {
          if (opts.events) ytEvents = opts.events;
          queueMicrotask(() => opts.events?.onReady?.({ target: defaultYtPlayer }));
          return defaultYtPlayer;
        }
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/account/session')) {
          return { ok: true, status: 200, json: async () => ({ user: null, favorites: [] }) } as Response;
        }
        if (url.includes('/api/youtube/search')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, items: [], albums: [] }) } as Response;
        }
        if (url.includes('/api/artwork-proxy')) {
          if (url.includes('maxresdefault')) {
            return new Response('not found', { status: 404 });
          }
          return new Response(samplePngBytes, {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        if (url.includes('lrclib.net')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trackName: 'Anh Là Thằng Tồi',
              artistName: 'Phùng Khánh Linh',
              duration: 214,
              syncedLyrics: [
                '[00:02.00] Câu lời một mở màn',
                '[00:10.00] Câu lời hai đang hát',
                '[00:25.00] Câu lời ba cao trào',
                '[00:45.00] Câu lời bốn kết đoạn',
              ].join('\n'),
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll('.cinema-stage, dialog.share-studio-dialog, script[src="https://www.youtube.com/iframe_api"]').forEach((el) => el.remove());
    delete (window as unknown as Record<string, unknown>).documentPictureInPicture;
    delete (window as unknown as Record<string, unknown>).YT;
    vi.restoreAllMocks();
  });

  it('Task 1: ranks Bruno Mars primary album before featured album rosie ("Góp mặt") on /search?q=Bruno%20Mars and navigates Artist clicks to /artist/:slug across /search, TopbarSearch, and Ctrl+K', async () => {
    let currentLoc = { pathname: '/search', search: '?q=Bruno%20Mars' };

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/search?q=Bruno%20Mars']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.sr-page .albums-grid')));

    const albumCards = [...container.querySelectorAll<HTMLElement>('.sr-page .albums-grid .album-card')];
    const titles = albumCards.map((c) => c.querySelector('.album-card-title')?.textContent?.trim() ?? '');
    const magicIdx = titles.indexOf('24K Magic');
    const rosieIdx = titles.indexOf('rosie');
    expect(magicIdx).toBeGreaterThanOrEqual(0);
    expect(rosieIdx).toBeGreaterThan(magicIdx);

    const rosieArtistLabel = albumCards[rosieIdx]?.querySelector('.album-card-artist')?.textContent ?? '';
    expect(rosieArtistLabel).toContain('ROSÉ');
    expect(rosieArtistLabel).toContain('Góp mặt');

    expect(stripRedundantArtistPrefix('Bruno Mars - Dance With Me', 'Bruno Mars')).toBe('Dance With Me');
    expect(stripRedundantArtistPrefix('Sơn Tùng M-TP - Chúng Ta Của Tương Lai', 'Sơn Tùng M-TP')).toBe('Chúng Ta Của Tương Lai');
    expect(isLiveVariantOnlineTrack('Bruno Mars - I Just Might [Live at Tour]', 'Bruno Mars')).toBe(true);
    expect(isLiveVariantOnlineTrack("ZAYN - I Don't Wanna Live Forever", 'ZAYN')).toBe(false);
    expect(isLiveVariantOnlineTrack('Bruno Mars - Treasure [Live]', 'Bruno Mars live')).toBe(false);

    expect(container.querySelector('.sr-page .cp-add.sr-always')).toBeNull();

    // Clicking Top Result Artist ("Bruno Mars") on /search navigates directly to /artist/bruno-mars
    const topLink = container.querySelector<HTMLButtonElement>('.sr-top-card .sr-top-link')!;
    expect(topLink.textContent).toBe('Bruno Mars');
    await act(async () => {
      topLink.click();
    });
    await flushLazy(() => currentLoc.pathname === '/artist/bruno-mars' && Boolean(container.querySelector('[data-testid="artist-page"]')));
    expect(currentLoc.pathname).toBe('/artist/bruno-mars');
    expect(container.querySelector('.artist-play-circle')?.getAttribute('aria-label')).toBe('Phát tất cả');

    // Clicking Artist in TopbarSearch saves recent history AND navigates to /artist/phung-khanh-linh
    const topbarInput = container.querySelector<HTMLInputElement>('#music-search')!;
    act(() => {
      topbarInput.focus();
      setInputValue(topbarInput, 'Phùng Khánh Linh');
    });
    const topbarArtistBtn = [...container.querySelectorAll<HTMLButtonElement>('#topbar-search-dropdown .cmd-palette-row .cp-row-btn')].find(
      (btn) => btn.querySelector('.cp-thumb.is-artist') !== null,
    )!;
    expect(topbarArtistBtn).toBeTruthy();
    await act(async () => {
      topbarArtistBtn.click();
    });
    expect(currentLoc.pathname).toBe('/artist/phung-khanh-linh');
    expect(readRichRecentSearches()[0]).toMatchObject({ kind: 'artist', title: 'Phùng Khánh Linh' });

    // Clicking Artist in Ctrl+K CommandPalette navigates to /artist/wren-evans WITHOUT writing recent history
    const historyCountBeforePalette = readRichRecentSearches().length;
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const paletteInput = container.querySelector<HTMLInputElement>('dialog.cmd-palette #cmd-palette-search')!;
    act(() => {
      setInputValue(paletteInput, 'Wren Evans');
    });
    const paletteArtistBtn = [...container.querySelectorAll<HTMLButtonElement>('dialog.cmd-palette .cmd-palette-row .cp-row-btn')].find(
      (btn) => btn.querySelector('.cp-thumb.is-artist') !== null,
    )!;
    expect(paletteArtistBtn).toBeTruthy();
    await act(async () => {
      paletteArtistBtn.click();
    });
    expect(currentLoc.pathname).toBe('/artist/wren-evans');
    expect(readRichRecentSearches()).toHaveLength(historyCountBeforePalette);
  });

  it('Task 2: removes .cinema-source-pill, toggles CinemaStage via F11, locks CinemaStage auto-scroll on wheel with "Về câu đang hát" resume without seeking, and clears stale album queueName on Autoplay', async () => {
    const scrollToSpy = vi.fn();
    vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation((...args: unknown[]) => {
      scrollToSpy(...args);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('cinema-lyric-line')
        ? [...(this.parentElement?.children ?? [])].indexOf(this) * 80
        : 0;
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/album/album_tan_mui']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.btn-hero-play')));

    // Start playing album "Tận Mùi"
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.btn-hero-play')?.click();
    });
    await flushLazy(() => !container.querySelector<HTMLButtonElement>('.player-cinema-toggle')?.disabled);

    const cinemaBtn = container.querySelector<HTMLButtonElement>('.player-cinema-toggle')!;
    expect(cinemaBtn.getAttribute('data-tooltip')).toBe('Chế độ sân khấu (F / F11)');

    // Press F11 -> preventDefault() called & CinemaStage opens without .cinema-source-pill
    const f11OpenEvent = new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(f11OpenEvent);
    });
    expect(f11OpenEvent.defaultPrevented).toBe(true);
    await flushLazy(() => Boolean(document.querySelector('[data-testid="cinema-stage"]')));

    const stage = document.querySelector<HTMLElement>('[data-testid="cinema-stage"]')!;
    expect(stage.querySelector('.cinema-source-pill')).toBeNull();

    // Wait for synced lyrics inside CinemaStage
    act(() => {
      playbackProgressStore.setProgress({ position: 12, duration: 214 });
    });
    await flushLazy(() => stage.querySelectorAll('.cinema-lyric-line').length === 4);
    seekToSpy.mockClear();

    const lyricsScroll = stage.querySelector<HTMLElement>('.cinema-lyrics-scroll')!;
    expect(stage.querySelector('.cinema-lyrics-resume')).toBeNull();

    // User scrolls manually via wheel -> pauses auto-scroll & reveals "Về câu đang hát"
    await act(async () => {
      lyricsScroll.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 160 }));
    });
    const resumeBtn = stage.querySelector<HTMLButtonElement>('.cinema-lyrics-resume');
    expect(resumeBtn).not.toBeNull();
    expect(resumeBtn?.getAttribute('aria-label')).toBe('Đồng bộ về câu đang hát');
    expect(resumeBtn?.textContent).toContain('Đồng bộ');

    scrollToSpy.mockClear();
    // Playback advances to next lyric line (26s) -> auto-scroll stays locked!
    act(() => {
      playbackProgressStore.setProgress({ position: 26, duration: 214 });
    });
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Clicking "Về câu đang hát" scrolls smoothly back WITHOUT seeking audio
    await act(async () => {
      resumeBtn!.click();
    });
    expect(stage.querySelector('.cinema-lyrics-resume')).toBeNull();
    expect(scrollToSpy).toHaveBeenCalled();
    expect(seekToSpy).not.toHaveBeenCalled();

    // Press F11 again -> closes CinemaStage cleanly
    const f11CloseEvent = new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(f11CloseEvent);
    });
    expect(f11CloseEvent.defaultPrevented).toBe(true);
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();

    // Open NowPlayingPanel -> initially shows album sourceName "Tân Mùi"
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.player-now-playing-toggle')?.click();
    });
    expect(container.querySelector('#np-panel-heading')?.textContent).toBe('Tân Mùi');

    // Verify 24K Magic is outside album_tan_mui
    const tanMuiAlbum = CURATED_ALBUMS.find((a) => a.release_id === 'album_tan_mui')!;
    expect(tanMuiAlbum.tracks.some((t) => t.provider_track_id === 'UqyT8IEBkvY')).toBe(false);

    // Advance past all 15 Tân Mùi tracks via next button so queue slides into Autoplay (fromCollection: false)
    await act(async () => {
      const nextBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Bài tiếp theo"]')!;
      for (let i = 0; i < 15; i++) {
        nextBtn.click();
      }
    });

    expect(container.querySelector('#np-panel-heading')?.textContent).not.toBe('Tân Mùi');
  });

  it('Task 3 & 4: pins .studio-footer outside .studio-grid with hqdefault fallback, preloads YouTube IFrame script without extra iframes, skips error 153 forward (not backward), and locks Cinema/PiP on Mobile', async () => {
    // 1. preloadYouTubeIframeApi appends script once without creating any iframe
    delete (window as unknown as Record<string, unknown>).YT;
    const scriptErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    preloadYouTubeIframeApi();
    preloadYouTubeIframeApi();
    scriptErrSpy.mockRestore();
    expect(document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]')).toHaveLength(1);
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').forEach((s) => s.remove());

    // Restore YT mock
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: typeof ytEvents }) {
          if (opts.events) ytEvents = opts.events;
          queueMicrotask(() => opts.events?.onReady?.({ target: defaultYtPlayer }));
          return defaultYtPlayer;
        }
      },
    });

    // 2. Mobile viewport (390×844): locks CinemaStage & DocumentPipPlayer, keeps ShareStudio .studio-footer outside .studio-grid
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 768px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      writable: true,
      value: { requestWindow: vi.fn() },
    });

    const proxyRequestedUrls: string[] = [];
    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === 'string' ? input : input.toString();
        if (u.includes('/api/artwork-proxy')) proxyRequestedUrls.push(u);
        return baseFetch(input, init);
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.youtube-player, .youtube-audio-engine')));
    expect(container.querySelector('section.youtube-player')).not.toBeNull();

    // Mobile hides Cinema & PiP toggles and blocks F / F11 shortcuts
    expect(container.querySelector('.player-cinema-toggle')).toBeNull();
    expect(container.querySelector('.player-pip-toggle')).toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
    });
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();

    // Open mobile NowPlayingSheet -> Lyrics -> ShareStudioModal with maxresdefault cover fallback test
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.player-track-open')?.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-sheet-id="now-playing"]')));
    await act(async () => {
      const lyricsBtn = container.querySelector<HTMLButtonElement>('[data-sheet-id="now-playing"] button[aria-label="Mở lời bài hát"]')
        ?? [...container.querySelectorAll<HTMLButtonElement>('[data-sheet-id="now-playing"] button')].find((b) => b.textContent?.includes('Lời bài hát'));
      lyricsBtn?.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="lyrics-open-share-studio"]')));
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="lyrics-open-share-studio"]')?.click();
    });
    await flushLazy(() => Boolean(document.body.querySelector('[data-testid="share-studio-modal"]')));

    const studioModal = document.body.querySelector<HTMLElement>('[data-testid="share-studio-modal"]')!;
    const studioGrid = studioModal.querySelector<HTMLElement>('.studio-grid')!;
    const studioFooter = studioModal.querySelector<HTMLElement>('footer.studio-footer')!;
    const downloadBtn = studioModal.querySelector<HTMLElement>('[data-testid="studio-download-png-btn"]')!;
    expect(studioFooter).not.toBeNull();
    expect(studioFooter.contains(downloadBtn)).toBe(true);
    expect(studioGrid.contains(downloadBtn)).toBe(false);
    expect(studioFooter.parentElement?.classList.contains('studio-shell')).toBe(true);

    // 2b. ShareStudioModal retries hqdefault.jpg when maxresdefault.jpg returns 404 from /api/artwork-proxy
    const { ShareStudioModal } = await import('./ShareStudioModal');
    proxyRequestedUrls.length = 0;
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(
        <ShareStudioModal
          track={{
            id: 'yt-zepHPnUDROE',
            provider: 'youtube',
            youtube_id: 'zepHPnUDROE',
            title: 'Từng Quen',
            artist: 'Wren Evans',
            duration_ms: 175000,
            source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
            artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/maxresdefault.jpg',
            streamable: false,
            analytics_allowed: false,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushLazy(() => proxyRequestedUrls.some((u) => u.includes('hqdefault.jpg')));
    expect(proxyRequestedUrls.some((u) => u.includes('maxresdefault.jpg'))).toBe(true);
    expect(proxyRequestedUrls.some((u) => u.includes('hqdefault.jpg'))).toBe(true);

    // 3. Error 153 in audioOnly YouTubeEmbedPlayer auto-skips forward, but stops when stepping backward via previous()
    act(() => root.unmount());
    vi.useFakeTimers();
    const loadVideoSpy = vi.fn();
    let pState = -1;
    const errPlayer = {
      ...defaultYtPlayer,
      loadVideoById: loadVideoSpy,
      getPlayerState: () => pState,
    };
    let errEvents: typeof ytEvents = {};
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: typeof ytEvents }) {
          if (opts.events) errEvents = opts.events;
          return errPlayer;
        }
      },
    });

    const controlsRef = { current: null as import('./YouTubeEmbedPlayer').YouTubeControls | null };
    const testQueue = [
      { id: 'ERR15300001', title: 'Blocked 153', artist: 'Artist A' },
      { id: 'OKVIDEO0002', title: 'Playable 2', artist: 'Artist B' },
    ];
    root = createRoot(container);
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          audioOnly={true}
          selection={{ ...testQueue[0], queue: testQueue }}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={vi.fn()}
          controls={controlsRef}
        />,
      );
    });
    act(() => errEvents.onReady?.({ target: errPlayer }));

    // Forward error 153 auto-skips to track 2 after 1250ms
    act(() => errEvents.onError?.({ target: errPlayer, data: 153 }));
    act(() => {
      vi.advanceTimersByTime(1300);
    });
    expect(loadVideoSpy).toHaveBeenCalledWith('OKVIDEO0002');

    // Mark track 2 playing, then step backward to track 1 -> error 153 MUST NOT auto-skip forward!
    act(() => {
      pState = 1;
      errEvents.onStateChange?.({ target: errPlayer, data: 1 });
    });
    act(() => controlsRef.current?.previous());
    loadVideoSpy.mockClear();
    act(() => {
      pState = -1;
      errEvents.onError?.({ target: errPlayer, data: 153 });
      vi.advanceTimersByTime(3000);
    });
    expect(loadVideoSpy).not.toHaveBeenCalled();
  });
});
