// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import App from '../App';
import { player } from '../player/engine';
import { playbackProgressStore } from '../player/playbackProgressStore';
import { lyricsStore } from '../player/lyricsStore';
import {
  buildArtistProfilePath,
  getPrimaryArtistHref,
  resolveArtistProfile,
  splitArtistCredits,
  toArtistSlug,
} from '../player/artistDirectory';
import {
  buildTrackShareUrl,
  createPendingSeekLock,
  doesTrackMatchPendingSeek,
  parseDeepLinkParams,
  resolveDeepLinkTrack,
} from '../player/shareLinks';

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

describe('Flagship 7A — Artist Hub, Cinema Stage, Document PiP & Exact-Second Deep-Links', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockYtCurrentTime = 10;

  beforeAll(async () => {
    await Promise.all([
      import('./ArtistPage'),
      import('./CinemaStage'),
      import('./DocumentPipPlayer'),
    ]);
  });

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mockYtCurrentTime = 10;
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

    const defaultYtPlayer = {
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
      getDuration: () => 214,
      getCurrentTime: () => mockYtCurrentTime,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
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
        if (url.includes('/api/albums')) {
          return { ok: true, status: 200, json: async () => ({ albums: [] }) } as Response;
        }
        if (url.includes('lrclib.net')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trackName: 'Anh Là Thằng Tồi',
              artistName: 'Phùng Khánh Linh',
              duration: 214,
              syncedLyrics: '[00:05.00] Câu mở đầu đêm thành phố\n[00:42.00] Ánh đèn phản chiếu trên mặt gương\n[01:05.00] Điệp khúc vang lên giữa màn mưa',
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
    document.querySelectorAll('.cinema-stage').forEach((el) => el.remove());
    delete (window as unknown as Record<string, unknown>).documentPictureInPicture;
    delete (window as unknown as Record<string, unknown>).YT;
    vi.restoreAllMocks();
  });

  it('Task 1: aggregates curated artists (including ft./x/& collaborations), handles non-catalog fallback cleanly, and navigates via Artist links with zero DOM nesting errors', async () => {
    expect(toArtistSlug('Phùng Khánh Linh')).toBe('phung-khanh-linh');
    expect(toArtistSlug('Vũ.')).toBe('vu');
    expect(toArtistSlug('The Weeknd')).toBe('the-weeknd');

    expect(getPrimaryArtistHref('YouTube')).toBeNull();
    expect(getPrimaryArtistHref('Nhạc trên máy')).toBeNull();
    expect(getPrimaryArtistHref('SW Music')).toBeNull();
    expect(getPrimaryArtistHref('Khám phá âm nhạc độc lập.')).toBeNull();

    expect(splitArtistCredits('LyLy ft. HIEUTHUHAI')).toEqual(['LyLy', 'HIEUTHUHAI']);
    expect(splitArtistCredits('Đen x JustaTee')).toEqual(['Đen', 'JustaTee']);
    expect(splitArtistCredits('ROSÉ & Bruno Mars')).toEqual(['ROSÉ', 'Bruno Mars']);

    const lylyProfile = resolveArtistProfile('lyly');
    const hthProfile = resolveArtistProfile('hieuthuhai');
    expect(lylyProfile.isCurated).toBe(true);
    expect(hthProfile.isCurated).toBe(true);
    expect(lylyProfile.popularTracks.some((t) => t.youtube_id === 'ql0e9SdngD8')).toBe(true);
    expect(hthProfile.popularTracks.some((t) => t.youtube_id === 'ql0e9SdngD8')).toBe(true);

    const pklProfile = resolveArtistProfile('phung-khanh-linh');
    expect(pklProfile.isCurated).toBe(true);
    expect(pklProfile.albums.length).toBeGreaterThanOrEqual(2);
    expect(pklProfile.popularTracks.length).toBeGreaterThan(5);
    expect(pklProfile.relatedArtists.length).toBeGreaterThan(0);

    expect(buildArtistProfilePath('Nghệ Sĩ Mới')).toBe('/artist/nghe-si-moi?name=Ngh%E1%BB%87%20S%C4%A9%20M%E1%BB%9Bi');

    const errorSpy = vi.spyOn(console, 'error');
    let currentLoc = { pathname: '/', search: '' };

    // Render App on non-catalog artist route -> clean fallback + "Tìm trên SW Music"
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/artist/nghe-si-moi?name=Ngh%E1%BB%87%20S%C4%A9%20M%E1%BB%9Bi']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="artist-page"]')));

    const fallbackPage = container.querySelector('[data-testid="artist-page"]')!;
    expect(fallbackPage).not.toBeNull();
    expect(fallbackPage.querySelector('h1')?.textContent).toBe('Nghệ Sĩ Mới');
    const searchPill = fallbackPage.querySelector<HTMLAnchorElement>('a.artist-search-cta')!;
    expect(searchPill).not.toBeNull();
    expect(searchPill.textContent).toContain('Tìm trên SW Music');
    expect(searchPill.getAttribute('href')).toBe('/search?q=Ngh%E1%BB%87%20S%C4%A9%20M%E1%BB%9Bi');

    // Play a curated track, verify PlayerBar & NowPlayingPanel artist links and zero invalid DOM nesting
    await act(async () => {
      root.render(
        <MemoryRouter key="play-pkl" initialEntries={['/?play=yt-sxQCA_k_PcM']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('.player-meta .sw-artist-link')));

    expect(container.querySelectorAll('button a, button button, a button, a a')).toHaveLength(0);

    const playerArtistLink = container.querySelector<HTMLAnchorElement>('.player-meta .sw-artist-link')!;
    expect(playerArtistLink).not.toBeNull();
    expect(playerArtistLink.getAttribute('href')).toBe('/artist/phung-khanh-linh');

    const npToggle = container.querySelector<HTMLButtonElement>('.player-now-playing-toggle')!;
    await act(async () => {
      npToggle.click();
    });
    const npArtistLink = container.querySelector<HTMLAnchorElement>('.np-artist .sw-artist-link')!;
    expect(npArtistLink).not.toBeNull();
    expect(npArtistLink.getAttribute('href')).toBe('/artist/phung-khanh-linh');
    expect(container.querySelectorAll('button a, button button, a button, a a')).toHaveLength(0);

    await act(async () => {
      npArtistLink.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="artist-page"]')));
    expect(currentLoc.pathname).toBe('/artist/phung-khanh-linh');

    const pklHub = container.querySelector('[data-testid="artist-page"]')!;
    expect(pklHub).not.toBeNull();
    expect(pklHub.textContent).toContain('Nghệ sĩ tuyển chọn');
    expect(pklHub.querySelector('h1')?.textContent).toBe('Phùng Khánh Linh');
    expect(pklHub.querySelectorAll('.artist-track-row')).toHaveLength(5);

    const moreBtn = pklHub.querySelector<HTMLButtonElement>('.artist-more-btn')!;
    expect(moreBtn).not.toBeNull();
    await act(async () => {
      moreBtn.click();
    });
    expect(pklHub.querySelectorAll('.artist-track-row').length).toBeGreaterThan(5);
    expect(pklHub.querySelectorAll('.artist-album-card').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('button a, button button, a button, a a')).toHaveLength(0);

    const domNestingErrors = errorSpy.mock.calls.filter((args) =>
      args.some((arg) => typeof arg === 'string' && /cannot be a descendant of|validateDOMNesting/i.test(arg)),
    );
    expect(domNestingErrors).toHaveLength(0);
  });

  it('Task 2: CinemaStage guards F shortcut, auto-hides controls after 3s idle, and auto-closes on fullscreenchange exit or pathname change', async () => {
    let currentLoc = { pathname: '/', search: '' };

    // 1. With no activeTrack, pressing F does nothing and Cinema button is disabled
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });

    const cinemaBtnEmpty = container.querySelector<HTMLButtonElement>('.player-cinema-toggle')!;
    expect(cinemaBtnEmpty).not.toBeNull();
    expect(cinemaBtnEmpty.disabled).toBe(true);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    });
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();

    // 2. Load an active track
    await act(async () => {
      root.render(
        <MemoryRouter key="with-track" initialEntries={['/?play=yt-sxQCA_k_PcM']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => !container.querySelector<HTMLButtonElement>('.player-cinema-toggle')?.disabled);

    // Pressing F while focused inside Topbar search <input> is ignored
    const searchInput = container.querySelector<HTMLInputElement>('.topbar-search input')!;
    await act(async () => {
      searchInput.focus();
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    });
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();
    await act(async () => {
      searchInput.blur();
    });

    // Pressing F on window opens CinemaStage
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    });
    await flushLazy(() => Boolean(document.querySelector('[data-testid="cinema-stage"]')));

    const stage = document.querySelector<HTMLElement>('[data-testid="cinema-stage"]')!;
    expect(stage).not.toBeNull();
    expect(stage.getAttribute('data-idle')).toBe('false');

    // Use fake timers to verify 3000ms idle auto-hide and instant wake on pointermove
    vi.useFakeTimers();
    await act(async () => {
      stage.dispatchEvent(new Event('pointermove', { bubbles: true }));
    });
    await act(async () => {
      vi.advanceTimersByTime(3050);
    });
    expect(stage.getAttribute('data-idle')).toBe('true');

    await act(async () => {
      stage.dispatchEvent(new Event('pointermove', { bubbles: true }));
    });
    expect(stage.getAttribute('data-idle')).toBe('false');
    vi.useRealTimers();

    // Exiting native fullscreen via browser Esc (fullscreenchange with fullscreenElement === null) closes CinemaStage in 1 step
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();

    // Reopen via PlayerBar Cinema button, then click Artist link inside CinemaStage -> closes stage & navigates
    const cinemaBtn = container.querySelector<HTMLButtonElement>('.player-cinema-toggle')!;
    expect(cinemaBtn.disabled).toBe(false);
    await act(async () => {
      cinemaBtn.click();
    });
    await flushLazy(() => Boolean(document.querySelector('[data-testid="cinema-stage"]')));
    const reopenedStage = document.querySelector<HTMLElement>('[data-testid="cinema-stage"]')!;
    expect(reopenedStage).not.toBeNull();

    const stageArtistLink = reopenedStage.querySelector<HTMLAnchorElement>('.cinema-artist-link')!;
    expect(stageArtistLink).not.toBeNull();
    await act(async () => {
      stageArtistLink.click();
    });
    await flushLazy(() => currentLoc.pathname === '/artist/phung-khanh-linh');
    expect(currentLoc.pathname).toBe('/artist/phung-khanh-linh');
    expect(document.querySelector('[data-testid="cinema-stage"]')).toBeNull();
  });

  it('Task 3: invokes window.documentPictureInPicture.requestWindow synchronously inside user click, renders interactive scrub slider + controls + Up Next without lyrics, and cleans up on pagehide', async () => {
    const pipDoc = document.implementation.createHTMLDocument('SW PiP');
    const pipTarget = new EventTarget();
    let isPipClosed = false;
    const mockPipWindow = {
      document: pipDoc,
      get closed() {
        return isPipClosed;
      },
      close: vi.fn(() => {
        isPipClosed = true;
      }),
      addEventListener: pipTarget.addEventListener.bind(pipTarget),
      removeEventListener: pipTarget.removeEventListener.bind(pipTarget),
      dispatchEvent: pipTarget.dispatchEvent.bind(pipTarget),
    } as unknown as Window;

    let syncGestureObserved = false;
    let insideClickStack = false;
    const requestWindowMock = vi.fn((opts?: { width?: number; height?: number }) => {
      syncGestureObserved = insideClickStack;
      expect(opts).toEqual({ width: 360, height: 184 });
      return Promise.resolve(mockPipWindow);
    });

    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      writable: true,
      value: { requestWindow: requestWindowMock },
    });

    const ytSeekSpy = vi.fn();
    const ytPlayerForPip = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: ytSeekSpy,
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => mockYtCurrentTime,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: ytPlayerForPip }));
          return ytPlayerForPip;
        }
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => !container.querySelector<HTMLButtonElement>('.player-pip-toggle')?.disabled);

    mockYtCurrentTime = 43;
    act(() => {
      playbackProgressStore.setProgress({ position: 43, duration: 214 });
    });

    const pipBtn = container.querySelector<HTMLButtonElement>('.player-pip-toggle')!;
    expect(pipBtn).not.toBeNull();
    expect(pipBtn.disabled).toBe(false);

    await act(async () => {
      insideClickStack = true;
      pipBtn.click();
      // Verify requestWindow was invoked synchronously BEFORE awaiting microtasks/lazy chunk!
      expect(requestWindowMock).toHaveBeenCalledTimes(1);
      insideClickStack = false;
    });
    expect(syncGestureObserved).toBe(true);

    await flushLazy(() => {
      const pipRoot = pipDoc.body.querySelector('[data-testid="document-pip-player"]');
      const pipStyles = pipDoc.head.querySelector('style[data-sw-pip-styles]');
      const slider = pipDoc.body.querySelector('[role="slider"][aria-label="Tua bài hát"]');
      return Boolean(pipRoot && pipStyles && slider);
    });

    const pipRoot = pipDoc.body.querySelector('[data-testid="document-pip-player"]')!;
    expect(pipRoot).not.toBeNull();
    const stylesText = pipDoc.head.querySelector('style[data-sw-pip-styles]')?.textContent ?? '';
    expect(stylesText).toContain('@media (max-height: 108px)');
    expect(stylesText).toContain('@media (min-height: 109px) and (max-height: 219px)');
    expect(stylesText).toContain('@media (min-height: 109px) and (max-height: 174px)');
    expect(stylesText).toContain('@media (min-height: 220px)');
    expect(stylesText).toContain('@media (min-height: 270px)');
    expect(stylesText).toContain('@media (min-height: 440px)');
    expect(stylesText).toContain('@media (min-height: 109px) and (max-width: 309px)');
    expect(stylesText).toContain('.sw-pip-art::after');

    // Verify 3-tier Spotify "My Lady" separation: .sw-pip-topbar, .sw-pip-stage-overlay (inside .sw-pip-stage), and separate .sw-pip-info-row
    const stageEl = pipDoc.body.querySelector('.sw-pip-stage');
    const stageOverlay = pipDoc.body.querySelector('.sw-pip-stage-overlay');
    const infoRow = pipDoc.body.querySelector('.sw-pip-info-row');
    expect(pipDoc.body.querySelector('.sw-pip-topbar')).not.toBeNull();
    expect(stageEl).not.toBeNull();
    expect(stageOverlay).not.toBeNull();
    expect(infoRow).not.toBeNull();
    expect(stageOverlay?.contains(pipDoc.body.querySelector('[data-testid="pip-scrub-bar"]')!)).toBe(true);
    expect(infoRow?.contains(stageOverlay!)).toBe(false);
    expect(stageOverlay?.contains(infoRow!)).toBe(false);

    // Enriched catalog queue items show real formatted durations (never '--:--' for catalog items)
    const liveQueueItems = [...pipDoc.body.querySelectorAll('[data-testid="pip-queue-item"]')];
    expect(liveQueueItems.length).toBeGreaterThan(0);
    expect(liveQueueItems.some((el) => /\b\d+:\d{2}\b/.test(el.textContent ?? ''))).toBe(true);
    expect(liveQueueItems.every((el) => !(el.textContent ?? '').includes('--:--'))).toBe(true);

    // No native <input type="range"> anywhere (replaced by custom 3px volume slider)
    expect(pipDoc.body.querySelector('input[type="range"]')).toBeNull();

    // Lyrics are completely removed from DocumentPipPlayer
    expect(pipDoc.body.querySelector('[data-testid="pip-lyric-line"]')).toBeNull();

    // Interactive scrub bar seeks accurately on click/drag
    const scrubSlider = pipDoc.body.querySelector<HTMLElement>('[role="slider"][aria-label="Tua bài hát"]')!;
    expect(scrubSlider).not.toBeNull();
    vi.spyOn(scrubSlider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 14,
      width: 200,
      height: 14,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    await act(async () => {
      scrubSlider.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 100 }));
    });
    expect(ytSeekSpy).toHaveBeenCalledWith(107, true);

    // Transport controls & text-only Spotify Queue section are rendered with strict 3-vs-3 left/right symmetry around Play
    const leftSide = pipDoc.body.querySelector('.sw-pip-controls-side.is-left');
    const rightSide = pipDoc.body.querySelector('.sw-pip-controls-side.is-right');
    expect(leftSide?.querySelectorAll('button')).toHaveLength(3);
    expect(rightSide?.querySelectorAll('button')).toHaveLength(3);
    expect(pipDoc.body.querySelector('[aria-label="Xáo trộn"]')).not.toBeNull();
    expect(pipDoc.body.querySelector('[aria-label^="Lặp lại"]')).not.toBeNull();
    expect(pipDoc.body.querySelector('[aria-label="Chia sẻ bài hát"]')).not.toBeNull();
    expect(stylesText).not.toContain('.sw-pip-vol-wrap:focus-within');
    const queueSection = pipDoc.body.querySelector('[data-testid="pip-queue-section"]');
    expect(queueSection).not.toBeNull();
    expect(queueSection?.textContent).toContain('Hàng đợi');
    expect(queueSection?.querySelector('img')).toBeNull();

    // Full-frame Settings screen opens via SlidersHorizontal, toggles switches, and closes via "Xong"
    const settingsBtn = pipDoc.body.querySelector<HTMLButtonElement>('[data-testid="pip-settings-btn"]')!;
    expect(settingsBtn).not.toBeNull();
    await act(async () => {
      settingsBtn.click();
    });
    const settingsScreen = pipDoc.body.querySelector('[data-testid="pip-settings-screen"]');
    expect(settingsScreen).not.toBeNull();
    expect(settingsScreen?.textContent).toContain('Cài đặt trình phát nổi');
    const switches = [...pipDoc.body.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
    expect(switches).toHaveLength(2);
    expect(switches[0]?.textContent).toContain('Màu nền theo ảnh bìa');
    expect(switches[1]?.textContent).toContain('Hàng đợi');
    await act(async () => {
      switches[0]?.click();
      switches[1]?.click();
    });
    expect(pipRoot.getAttribute('data-adaptive')).toBe('false');
    expect(pipRoot.getAttribute('data-show-queue')).toBe('false');
    const doneBtn = pipDoc.body.querySelector<HTMLButtonElement>('[data-testid="pip-settings-done"]')!;
    expect(doneBtn.textContent?.trim()).toBe('Xong');
    await act(async () => {
      doneBtn.click();
    });
    expect(pipDoc.body.querySelector('[data-testid="pip-settings-screen"]')).toBeNull();
    expect(pipDoc.body.querySelector('[data-testid="pip-scrub-bar"]')).not.toBeNull();

    // Dispatch pagehide on pipWindow -> unmounts portal and resets button state cleanly
    await act(async () => {
      mockPipWindow.dispatchEvent(new Event('pagehide'));
    });
    expect(pipDoc.body.querySelector('[data-testid="document-pip-player"]')).toBeNull();
    expect(pipBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('Task 4: builds exact-second share URLs, intakes /?play=...&t=65, cleans URL, and cancels pendingSeek if user switches to Track B before ready', async () => {
    const sampleTrack: Track = {
      id: 'pkl_anh_la_thang_toi',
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

    expect(buildTrackShareUrl(sampleTrack, 0, 'https://swmusic.app')).toBe('https://swmusic.app/?play=yt-sxQCA_k_PcM');
    expect(buildTrackShareUrl(sampleTrack, 65.4, 'https://swmusic.app')).toBe('https://swmusic.app/?play=yt-sxQCA_k_PcM&t=65');
    expect(parseDeepLinkParams('?play=yt-sxQCA_k_PcM&t=65&utm=1')).toEqual({
      playId: 'yt-sxQCA_k_PcM',
      timeSec: 65,
      cleanedSearch: '?utm=1',
    });
    expect(resolveDeepLinkTrack('yt-sxQCA_k_PcM')?.title).toContain('Anh Là Thằng Tồi');

    const lockA = createPendingSeekLock(sampleTrack, 65);
    expect(doesTrackMatchPendingSeek({ id: 'sxQCA_k_PcM', provider: 'youtube' }, lockA)).toBe(true);
    expect(doesTrackMatchPendingSeek({ id: 'zepHPnUDROE', provider: 'youtube' }, lockA)).toBe(false);

    // Case A: Deep-link seeks Track A to 65s once when ready and cleans URL
    let ytEventsA: { onReady?: (e: { target: unknown }) => void } = {};
    const seekToSpyA = vi.fn();
    const ytPlayerA = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: seekToSpyA,
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => 0,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: typeof ytEventsA }) {
          ytEventsA = opts.events;
          return ytPlayerA;
        }
      },
    });

    let locA = { pathname: '/', search: '?play=yt-sxQCA_k_PcM&t=65' };
    await act(async () => {
      root.render(
        <MemoryRouter key="deeplink-a" initialEntries={['/?play=yt-sxQCA_k_PcM&t=65']}>
          <LocationProbe onChange={(loc) => { locA = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });

    expect(locA).toEqual({ pathname: '/', search: '' });
    expect(container.querySelector('.player-meta strong')?.textContent).toContain('Anh Là Thằng Tồi');
    expect(seekToSpyA).not.toHaveBeenCalled();

    await act(async () => {
      ytEventsA.onReady?.({ target: ytPlayerA });
    });
    expect(seekToSpyA).toHaveBeenCalledTimes(1);
    expect(seekToSpyA).toHaveBeenCalledWith(65, true);

    // Case B: User switches to Track B BEFORE Track A becomes ready -> pendingSeek(65) is canceled!
    let ytEventsB: { onReady?: (e: { target: unknown }) => void } = {};
    const seekToSpyB = vi.fn();
    const ytPlayerB = {
      ...ytPlayerA,
      seekTo: seekToSpyB,
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: typeof ytEventsB }) {
          ytEventsB = opts.events;
          return ytPlayerB;
        }
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter key="deeplink-b" initialEntries={['/?play=yt-sxQCA_k_PcM&t=65']}>
          <App />
        </MemoryRouter>,
      );
    });

    // Before ytEventsB.onReady fires for Track A, user clicks a DIFFERENT track card on Discovery Home!
    const otherCard = [...container.querySelectorAll<HTMLButtonElement>('.discovery-track-card')].find(
      (btn) => !btn.textContent?.includes('Anh Là Thằng Tồi'),
    )!;
    expect(otherCard).toBeTruthy();
    await act(async () => {
      otherCard.click();
    });

    // Now YouTube player finishes becoming ready on Track B -> must NOT seek to 65s!
    await act(async () => {
      ytEventsB.onReady?.({ target: ytPlayerB });
    });
    expect(seekToSpyB).not.toHaveBeenCalledWith(65, true);
  });

  it('Batch 7E-C: DocumentPipPlayer renders text-only queue with duration, custom volume slider, and enforces jamListenerLocked', async () => {
    const { DocumentPipPlayer } = await import('./DocumentPipPlayer');
    const pipDoc = document.implementation.createHTMLDocument('PiP Unit');
    const mockPipWindow = Object.assign(new EventTarget(), {
      document: pipDoc,
      closed: false,
      close: vi.fn(),
    }) as unknown as Window;

    const currentTrack: Track = {
      id: 'trk_now',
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

    const nextTrack: Track = {
      id: 'trk_next',
      provider: 'youtube',
      youtube_id: 'zepHPnUDROE',
      title: 'Chờ Anh Nhé',
      artist: 'Hoàng Dũng',
      duration_ms: 182000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    };

    const foreignZeroDurTrack: Track = {
      id: 'yt-unknownZero99',
      provider: 'youtube',
      youtube_id: 'unknownZero99',
      title: 'Unknown Foreign Track',
      artist: 'Guest Artist',
      duration_ms: 0,
      source_url: 'https://www.youtube.com/watch?v=unknownZero99',
      artwork_url: null,
      streamable: false,
      analytics_allowed: false,
    };

    const onSeek = vi.fn();
    const onSelectUpcomingTrack = vi.fn();
    const onVolumeChange = vi.fn();
    const onTogglePlayback = vi.fn();

    act(() => {
      playbackProgressStore.setProgress({ position: 46, duration: 214 });
      root.render(
        <DocumentPipPlayer
          pipWindow={mockPipWindow}
          track={currentTrack}
          playing
          liked={false}
          onFavorite={vi.fn()}
          onTogglePlayback={onTogglePlayback}
          prev={vi.fn()}
          next={vi.fn()}
          onSeek={onSeek}
          shuffle={false}
          repeat="off"
          onToggleShuffle={vi.fn()}
          onCycleRepeat={vi.fn()}
          volume={0.7}
          muted={false}
          onVolumeChange={onVolumeChange}
          onToggleMute={vi.fn()}
          upcomingTracks={[
            { id: 'q-1', track: nextTrack },
            { id: 'q-2', track: foreignZeroDurTrack },
          ]}
          onSelectUpcomingTrack={onSelectUpcomingTrack}
          jamListenerLocked={false}
          onPageHide={vi.fn()}
        />,
      );
    });

    // No native <input type="range"> anywhere
    expect(pipDoc.body.querySelector('input[type="range"]')).toBeNull();

    // Text-only queue row shows title · artist and formatted duration 3:02 without thumbnails; zero-duration foreign track hides '--:--' cleanly
    const queueItems = pipDoc.body.querySelectorAll<HTMLButtonElement>('[data-testid="pip-queue-item"]');
    expect(queueItems).toHaveLength(2);
    expect(queueItems[0]?.textContent).toContain('Chờ Anh Nhé');
    expect(queueItems[0]?.textContent).toContain('Hoàng Dũng');
    expect(queueItems[0]?.textContent).toContain('3:02');
    expect(queueItems[0]?.querySelector('img')).toBeNull();
    expect(queueItems[1]?.textContent).toContain('Unknown Foreign Track');
    expect(queueItems[1]?.textContent).not.toContain('--:--');
    expect(queueItems[1]?.querySelector('.sw-pip-queue-dur')).toBeNull();

    await act(async () => {
      queueItems[0]?.click();
    });
    expect(onSelectUpcomingTrack).toHaveBeenCalledWith('q-1');

    // Custom volume slider adjusts volume via keyboard & supports vertical pointer orientation
    const volSlider = pipDoc.body.querySelector<HTMLElement>('[role="slider"][aria-label="Âm lượng Miniplayer"]')!;
    expect(volSlider).not.toBeNull();
    await act(async () => {
      volSlider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(onVolumeChange).toHaveBeenCalledWith(0.75);

    vi.spyOn(volSlider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 10,
      right: 16,
      bottom: 64,
      width: 16,
      height: 54,
      x: 0,
      y: 10,
      toJSON: () => ({}),
    });
    await act(async () => {
      volSlider.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 8, clientY: 20, detail: 1 }));
    });
    expect(onVolumeChange).toHaveBeenLastCalledWith(0.8);
    expect(pipDoc.activeElement).not.toBe(volSlider);

    // Share button copies Share Studio link via pipWindow.navigator.clipboard and shows confirmation toast
    const pipWriteTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(mockPipWindow, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: pipWriteTextSpy } },
    });
    const shareBtn = pipDoc.body.querySelector<HTMLButtonElement>('[aria-label="Chia sẻ bài hát"]')!;
    expect(shareBtn).not.toBeNull();
    await act(async () => {
      shareBtn.click();
      await Promise.resolve();
    });
    expect(pipWriteTextSpy).toHaveBeenCalledTimes(1);
    expect(pipWriteTextSpy.mock.calls[0]?.[0]).toContain('?play=yt-sxQCA_k_PcM');
    expect(pipDoc.body.querySelector('[data-testid="pip-share-toast"]')?.textContent).toContain('Đã sao chép liên kết');

    // When clipboard write fails/denies in PiP, Share falls back to opening Share Studio directly
    pipWriteTextSpy.mockRejectedValueOnce(new Error('Document is not focused'));
    const mainWriteTextSpy = vi.fn().mockRejectedValue(new Error('Inactive document'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: mainWriteTextSpy },
    });
    const onOpenShareStudioSpy = vi.fn();
    act(() => {
      root.render(
        <DocumentPipPlayer
          pipWindow={mockPipWindow}
          track={currentTrack}
          playing
          liked={false}
          onFavorite={vi.fn()}
          onTogglePlayback={onTogglePlayback}
          prev={vi.fn()}
          next={vi.fn()}
          onSeek={onSeek}
          shuffle={false}
          repeat="off"
          onToggleShuffle={vi.fn()}
          onCycleRepeat={vi.fn()}
          volume={0.7}
          muted={false}
          onVolumeChange={onVolumeChange}
          onToggleMute={vi.fn()}
          upcomingTracks={[{ id: 'q-1', track: nextTrack }]}
          onSelectUpcomingTrack={onSelectUpcomingTrack}
          onOpenShareStudio={onOpenShareStudioSpy}
          jamListenerLocked={false}
          onPageHide={vi.fn()}
        />,
      );
    });
    await act(async () => {
      pipDoc.body.querySelector<HTMLButtonElement>('[data-testid="pip-share-btn"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onOpenShareStudioSpy).toHaveBeenCalledTimes(1);

    // Re-render with jamListenerLocked=true: controls, scrub bar, and queue items are locked
    onSeek.mockClear();
    onSelectUpcomingTrack.mockClear();
    act(() => {
      root.render(
        <DocumentPipPlayer
          pipWindow={mockPipWindow}
          track={currentTrack}
          playing
          liked={false}
          onFavorite={vi.fn()}
          onTogglePlayback={onTogglePlayback}
          prev={vi.fn()}
          next={vi.fn()}
          onSeek={onSeek}
          shuffle={false}
          repeat="off"
          onToggleShuffle={vi.fn()}
          onCycleRepeat={vi.fn()}
          volume={0.7}
          muted={false}
          onVolumeChange={onVolumeChange}
          onToggleMute={vi.fn()}
          upcomingTracks={[{ id: 'q-1', track: nextTrack }]}
          onSelectUpcomingTrack={onSelectUpcomingTrack}
          jamListenerLocked
          onPageHide={vi.fn()}
        />,
      );
    });

    expect(pipDoc.body.querySelector('.sw-pip-artist')?.textContent).toContain('Đồng bộ cùng Chủ phòng');
    const lockedScrub = pipDoc.body.querySelector<HTMLElement>('[data-testid="pip-scrub-bar"]')!;
    expect(lockedScrub.getAttribute('aria-disabled')).toBe('true');
    const lockedPlayBtns = [...pipDoc.body.querySelectorAll<HTMLButtonElement>('.sw-pip-btn.is-play')];
    expect(lockedPlayBtns.every((b) => b.disabled)).toBe(true);
    const lockedQueueItem = pipDoc.body.querySelector<HTMLButtonElement>('[data-testid="pip-queue-item"]')!;
    expect(lockedQueueItem.disabled).toBe(true);
    await act(async () => {
      lockedQueueItem.click();
    });
    expect(onSelectUpcomingTrack).not.toHaveBeenCalled();
  });
});
