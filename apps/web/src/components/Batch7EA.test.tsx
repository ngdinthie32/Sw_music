// @vitest-environment happy-dom
import { createHash } from 'node:crypto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { createApp } from '../../../api/src/app';
import { player } from '../player/engine';
import { playbackProgressStore } from '../player/playbackProgressStore';
import { lyricsStore } from '../player/lyricsStore';
import {
  createPersonalPlaylist,
  readPersonalPlaylists,
} from '../player/personalPlaylists';
import {
  AUTO_SKIP_SILENCE_STORAGE_KEY,
  clearMvSkipClientCache,
  createMvSkipController,
  findIntroSkipTarget,
  findOutroSkipStart,
  getCachedIntroOutroBounds,
  primeMvSkipClientCache,
  resolveEffectiveOutroStart,
  setAutoSkipSilenceEnabled,
  type AutoSkipToastNotice,
} from '../player/mvSkipStore';
import { isPlaceholderYouTubeMeta } from '../player/shareLinks';
import { CinemaStage } from './CinemaStage';
import { CrossfadeArtwork, resolveHighResTrackArtwork } from './CrossfadeArtwork';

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

describe('Batch 7E-A — Context Menu Add-to-Playlist, Non-Catalog Deep-Link Resolve, HD Artwork Fallback, Cinema Vinyl & SponsorBlock Auto-Skip', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await Promise.all([
      import('./SearchResultsPage'),
      import('./ArtistPage'),
      import('./CinemaStage'),
      import('./DocumentPipPlayer'),
      import('./SettingsPage'),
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
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll('.trm-popover, .cinema-stage').forEach((el) => el.remove());
    delete (window as unknown as Record<string, unknown>).YT;
    vi.restoreAllMocks();
  });

  it('1) opens TrackRowMoreMenu (•••) on /search and /artist with "Thêm vào danh sách phát" and adds tracks to personal playlists', async () => {
    const userId = 'user-7ea';
    const createdPl = createPersonalPlaylist(userId, 'Đêm Nhạc Của Tôi');
    expect(createdPl).not.toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/auth/session')) {
          return Response.json({
            user: { id: userId, email: 'test@swmusic.local', displayName: 'Listener 7EA' },
          });
        }
        if (url.includes('/api/auth/favorites')) {
          return Response.json({ tracks: [] });
        }
        if (url.includes('/api/youtube/search')) {
          return Response.json({ ok: true, items: [], albums: [] });
        }
        return Response.json({});
      }),
    );

    let currentLoc = { pathname: '/', search: '' };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/search?q=Ph%C3%B9ng%20Kh%C3%A1nh%20Linh']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });

    await flushLazy(
      () =>
        Boolean(container.querySelector('.account-trigger')?.textContent?.includes('Listener 7EA'))
        && container.querySelectorAll('.sr-song-row .trm-trigger').length > 0,
    );

    // Top result subtitle has clean text without pill box classes
    const topSub = container.querySelector<HTMLElement>('.sr-top-card .sr-top-sub');
    expect(topSub).not.toBeNull();
    expect(topSub?.textContent).toContain('Nghệ sĩ');

    // Open ••• menu on first song row in /search -> "Thêm vào danh sách phát" -> select playlist
    const firstSearchMore = container.querySelector<HTMLButtonElement>('.sr-song-row .trm-trigger')!;
    await act(async () => {
      firstSearchMore.click();
    });

    const popSearch = document.body.querySelector('.trm-popover')!;
    expect(popSearch).not.toBeNull();
    const addPlItem = [...popSearch.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    expect(addPlItem).toBeTruthy();

    await act(async () => {
      addPlItem.click();
    });

    const targetPlBtn = [...document.body.querySelectorAll<HTMLButtonElement>('.trm-popover [role="menuitem"]')].find(
      (b) => b.textContent?.includes('Đêm Nhạc Của Tôi'),
    )!;
    expect(targetPlBtn).toBeTruthy();

    await act(async () => {
      targetPlBtn.click();
    });

    expect(readPersonalPlaylists(userId)[0]?.videos).toHaveLength(1);
    expect(container.querySelector('.toast-message')?.textContent).toContain('Đêm Nhạc Của Tôi');

    // Navigate to /artist/phung-khanh-linh and verify ••• menu also creates/adds to playlist
    const topLink = container.querySelector<HTMLButtonElement>('.sr-top-card .sr-top-link')!;
    await act(async () => {
      topLink.click();
    });
    await flushLazy(() => currentLoc.pathname === '/artist/phung-khanh-linh' && container.querySelectorAll('.artist-track-row .trm-trigger').length > 0);

    const artistRows = container.querySelectorAll('.artist-track-row .trm-trigger');
    const secondArtistMore = (artistRows[1] ?? artistRows[0]) as HTMLButtonElement;
    await act(async () => {
      secondArtistMore.click();
    });

    const addFromArtistBtn = [...document.body.querySelectorAll<HTMLButtonElement>('.trm-popover [role="menuitem"]')].find(
      (b) => b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    expect(addFromArtistBtn).toBeTruthy();

    await act(async () => {
      addFromArtistBtn.click();
    });

    const createInstantBtn = [...document.body.querySelectorAll<HTMLButtonElement>('.trm-popover [role="menuitem"]')].find(
      (b) => b.textContent?.includes('+ Tạo danh sách phát mới'),
    )!;
    expect(createInstantBtn).toBeTruthy();

    await act(async () => {
      createInstantBtn.click();
    });

    const updatedPlaylists = readPersonalPlaylists(userId);
    expect(updatedPlaylists).toHaveLength(2);
    expect(updatedPlaylists[1]?.videos).toHaveLength(1);
  });

  it('2) resolves non-catalog share deep-link /?play=yt-<id> via /api/youtube/resolve and replaces "Video YouTube" / "YouTube" with real track & artist', async () => {
    expect(isPlaceholderYouTubeMeta('Video YouTube', 'YouTube')).toBe(true);
    expect(isPlaceholderYouTubeMeta('Ước Anh Tan Nát Con Tim', 'Phùng Khánh Linh')).toBe(false);

    const uncatalogedYtId = 'X9zUncat77A';
    const resolveCalls: string[] = [];

    const mockYtPlayer = {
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
      getDuration: () => 242,
      getCurrentTime: () => 8,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
      getVideoData: () => ({
        video_id: uncatalogedYtId,
        title: 'PHÙNG KHÁNH LINH - BÀI HÁT MỚI NGOÀI DANH MỤC (Official Audio)',
        author: 'Phùng Khánh Linh - Topic',
      }),
    };

    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: mockYtPlayer }));
          return mockYtPlayer;
        }
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/youtube/resolve')) {
          resolveCalls.push(url);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              track: {
                id: `yt-${uncatalogedYtId}`,
                title: 'PHÙNG KHÁNH LINH - BÀI HÁT MỚI NGOÀI DANH MỤC',
                artist: 'Phùng Khánh Linh - Topic',
              },
            }),
          } as Response;
        }
        if (url.includes('/api/youtube/skip-segments')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, segments: [] }) } as Response;
        }
        if (url.includes('/api/auth/session')) {
          return Response.json({ user: null });
        }
        return Response.json({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[`/?play=yt-${uncatalogedYtId}`]}>
          <App />
        </MemoryRouter>,
      );
    });

    await flushLazy(() => {
      const titleText = container.querySelector('.player-meta strong')?.textContent ?? '';
      return titleText.includes('BÀI HÁT MỚI NGOÀI DANH MỤC');
    });

    expect(resolveCalls.some((u) => u.includes(uncatalogedYtId))).toBe(true);
    const playerTitle = container.querySelector('.player-meta strong')?.textContent ?? '';
    const playerArtist = container.querySelector('.player-meta > span')?.textContent ?? '';
    expect(playerTitle).toBe('BÀI HÁT MỚI NGOÀI DANH MỤC');
    expect(playerTitle).not.toContain('Video YouTube');
    expect(playerTitle).not.toContain('PHÙNG KHÁNH LINH -');
    expect(playerArtist).toBe('Phùng Khánh Linh');
  });

  it('3) upgrades YouTube thumbnails in CrossfadeArtwork (maxresdefault -> sddefault -> hqdefault) on error or naturalWidth <= 160, and renders CinemaStage vinyl disc', async () => {
    // Curated album high-res lookup prefers square cover_url over hqdefault.jpg
    const curatedResolved = resolveHighResTrackArtwork({
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Anh Là Thằng Tồi',
      artist: 'Phùng Khánh Linh',
      album: 'CITOPIA',
      duration_ms: 214000,
      source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
      artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    });
    expect(curatedResolved.url).toContain('600x600bb.jpg');
    expect(curatedResolved.isYt).toBe(false);

    const citopiaResolved = resolveHighResTrackArtwork({
      id: 'yt-zepHPnUDROE',
      provider: 'youtube',
      youtube_id: 'zepHPnUDROE',
      title: 'Căn Gác Mùa Hè',
      artist: 'Phùng Khánh Linh',
      album: 'CITOPIA',
      duration_ms: 210000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    });
    expect(citopiaResolved.url).toContain('Citopia.webp');
    expect(citopiaResolved.isYt).toBe(false);

    // CrossfadeArtwork tier fallback chain: maxresdefault (120px placeholder) -> sddefault (404 error) -> hqdefault
    await act(async () => {
      root.render(
        <CrossfadeArtwork
          src="https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg"
          alt="HD Test"
          isYouTube={true}
        />,
      );
    });

    let img = container.querySelector<HTMLImageElement>('img.sw-crossfade-img.is-curr')!;
    expect(img).not.toBeNull();
    expect(img.src).toBe('https://i.ytimg.com/vi/AbCdEf12345/maxresdefault.jpg');
    expect(img.classList.contains('is-yt-crop')).toBe(false);

    // Simulate YouTube 120×90 grey placeholder HTTP 200 (naturalWidth = 120 <= 160) -> steps down to sddefault.jpg
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 120 });
    await act(async () => {
      img.dispatchEvent(new Event('load'));
    });

    img = container.querySelector<HTMLImageElement>('img.sw-crossfade-img.is-curr')!;
    expect(img.src).toBe('https://i.ytimg.com/vi/AbCdEf12345/sddefault.jpg');
    expect(img.classList.contains('is-yt-crop')).toBe(true);

    // Simulate network/404 error on sddefault.jpg -> steps down to hqdefault.jpg
    await act(async () => {
      img.dispatchEvent(new Event('error'));
    });

    img = container.querySelector<HTMLImageElement>('img.sw-crossfade-img.is-curr')!;
    expect(img.src).toBe('https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg');

    // CinemaStage artwork-only mode renders vinyl disc + ambient halo + strips redundant artist prefix
    await act(async () => {
      root.render(
        <CinemaStage
          track={{
            id: 'yt-sxQCA_k_PcM',
            provider: 'youtube',
            youtube_id: 'sxQCA_k_PcM',
            title: 'PHÙNG KHÁNH LINH - ƯỚC ANH TAN NÁT CON TIM (Official Audio)',
            artist: 'Phùng Khánh Linh',
            duration_ms: 245000,
            source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
            artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
            streamable: false,
            analytics_allowed: false,
          }}
          playing={true}
          liked={false}
          onTogglePlayback={vi.fn()}
          onSeek={vi.fn()}
          volume={0.8}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });

    const stage = document.body.querySelector('[data-testid="cinema-stage"]')!;
    expect(stage.querySelector('.cinema-track-title')?.textContent).toBe('ƯỚC ANH TAN NÁT CON TIM');
    const modeBtn = stage.querySelector<HTMLButtonElement>('.cinema-mode-btn')!;
    await act(async () => {
      modeBtn.click();
    });
    expect(stage.classList.contains('is-artwork-only')).toBe(true);
    expect(stage.querySelector('[data-testid="cinema-vinyl-disc"]')?.classList.contains('is-playing')).toBe(true);
    expect(stage.querySelector('.cinema-artwork-halo')).not.toBeNull();
  });

  it('4) hashes SHA-256 4-char prefix in /api/youtube/skip-segments with fail-silent 200, and mvSkipStore skips intro, fades out 400ms on outro, and restores 100% original volume on track switch', async () => {
    // Part A: API SponsorBlock k-anonymity & fail-silent check
    const targetId = 'zepHPnUDROE';
    const expectedHashPrefix = createHash('sha256').update(targetId).digest('hex').slice(0, 4);
    const seenFetchUrls: string[] = [];

    const api = createApp(
      { ping: async () => {}, insert: async () => 0 },
      (async (url: string | URL | Request) => {
        const str = url.toString();
        seenFetchUrls.push(str);
        if (str.includes('/skipSegments/')) {
          if (seenFetchUrls.length > 1) throw new Error('Network unreachable');
          return {
            ok: true,
            status: 200,
            json: async () => [
              { videoID: 'unrelated99', segments: [{ segment: [0, 30], category: 'music_offtopic' }] },
              { videoID: targetId, segments: [{ segment: [0, 12.5], category: 'music_offtopic' }] },
            ],
          } as unknown as Response;
        }
        return { ok: false, status: 404 } as unknown as Response;
      }) as typeof fetch,
    );

    try {
      const okResp = await api.inject({ method: 'GET', url: `/api/youtube/skip-segments?videoId=${targetId}` });
      expect(okResp.statusCode).toBe(200);
      expect(seenFetchUrls[0]).toContain(`/api/skipSegments/${expectedHashPrefix}`);
      expect(okResp.json()).toEqual({ ok: true, segments: [[0, 12.5]] });

      const errResp = await api.inject({ method: 'GET', url: '/api/youtube/skip-segments?videoId=sxQCA_k_PcM' });
      expect(errResp.statusCode).toBe(200);
      expect(errResp.json()).toEqual({ ok: true, segments: [] });
    } finally {
      await api.close();
    }

    // Part B: mvSkipStore intro jump + toast undo + 400ms outro fade-out + 100% volume restoration
    vi.useFakeTimers();
    setAutoSkipSilenceEnabled(true);
    expect(localStorage.getItem(AUTO_SKIP_SILENCE_STORAGE_KEY)).toBe('true');

    const segments: [number, number][] = [
      [0, 14],     // 14s intro skit (>= 8s -> triggers toast with "Phát từ đầu")
      [190, 218],  // outro credits from 190s to 218s on a 220s MV
    ];
    expect(findIntroSkipTarget(segments, 220)).toBe(14);
    expect(findOutroSkipStart(segments, 220)).toBe(190);

    let currentVolume = 0.8;
    const userConfiguredVolume = 0.8;
    const volumeHistory: number[] = [];
    const seekHistory: number[] = [];
    let advancedCount = 0;
    const toastLog: AutoSkipToastNotice[] = [];

    const ctrl = createMvSkipController({
      getEnabled: () => true,
      isTemporarilySuspended: () => false,
      getRepeatMode: () => 'off',
      getUserAudibleVolume: () => userConfiguredVolume,
      setPlayerVolume: (v) => {
        currentVolume = v;
        volumeHistory.push(v);
      },
      onSeek: (s) => seekHistory.push(s),
      onAdvanceNext: () => {
        advancedCount += 1;
      },
      onNotify: (notice) => {
        toastLog.push(notice);
      },
    });

    ctrl.setSession(targetId, 1, false);
    ctrl.setSegments(segments);
    ctrl.setPlaying(true);

    // 1. Playback starts at 0.5s -> immediately jumps to 14s and shows "Phát từ đầu" toast
    ctrl.onProgress(0.5, 220);
    expect(seekHistory).toEqual([14]);
    expect(toastLog).toHaveLength(1);
    expect(toastLog[0]?.message).toBe('Đã bỏ qua đoạn mở đầu');
    expect(toastLog[0]?.actionLabel).toBe('Phát từ đầu');

    // Clicking "Phát từ đầu" seeks back to 0 and does NOT re-skip intro on subsequent progress ticks
    toastLog[0]?.onAction?.();
    expect(seekHistory).toEqual([14, 0]);
    ctrl.onProgress(0.8, 220);
    expect(seekHistory).toEqual([14, 0]);

    // 2. Playback reaches outroStart (190.2s) -> 4 × 100ms smooth fade-out from 0.8 -> 0.6 -> 0.4 -> 0.2 -> 0,
    // then advances next AND immediately restores 100% of user volume (0.8)!
    volumeHistory.length = 0;
    ctrl.onProgress(190.2, 220);

    vi.advanceTimersByTime(100);
    expect(currentVolume).toBe(0.6);
    vi.advanceTimersByTime(100);
    expect(currentVolume).toBe(0.4);
    vi.advanceTimersByTime(100);
    expect(currentVolume).toBe(0.2);
    vi.advanceTimersByTime(100);

    expect(advancedCount).toBe(1);
    expect(currentVolume).toBe(0.8); // Restored to 100% of user's original 0.8 volume!

    // 3. Also verify mid-fade track switch restores 100% of user's original volume immediately
    ctrl.setSession('sxQCA_k_PcM', 2, false);
    ctrl.setSegments([[180, 210]]);
    ctrl.onProgress(181, 212);
    vi.advanceTimersByTime(200);
    expect(currentVolume).toBe(0.4); // Mid-fade

    // User switches track mid-fade -> immediately restored to 0.8!
    ctrl.setSession('newTrack123', 3, false);
    expect(currentVolume).toBe(0.8);

    ctrl.dispose();
  });

  it('5) resolves 3-tier MV tail trim (merged SponsorBlock, Studio LRC duration match, Universal Tail Trim -1.8s) and restores 100% original volume', () => {
    vi.useFakeTimers();

    // Tier 1: Merges adjacent music_offtopic segments separated by <= 2.5s in second half (>= 0.50 * duration)
    const splitOutroSegs: [number, number][] = [
      [0, 12],
      [185, 200],
      [202.2, 215], // gap 2.2s <= 2.5s; merged [185, 215] reaches >= 220 - 8 = 212 and cuts 35s >= 2.5s
    ];
    primeMvSkipClientCache('zepHPnUDROE', splitOutroSegs);
    expect(getCachedIntroOutroBounds('zepHPnUDROE', 220)).toEqual({ introEnd: 12, outroStart: 185 });
    expect(resolveEffectiveOutroStart(splitOutroSegs, 220)).toBe(185);

    // Tier 2: Studio recording cross-check when SponsorBlock has only intro ([0, 12]), MV = 230s, Studio LRC = 204s, lastLyric = 188s
    // expectedStudioEnd = 12 + 204 = 216 (diff = 14s in [4, 30], 216 >= 12 + 188 + 8 = 208)
    const introOnlySegs: [number, number][] = [[0, 12]];
    expect(
      resolveEffectiveOutroStart(introOnlySegs, 230, 12, {
        status: 'synced',
        matchedDurationSec: 204,
        lastLyricTime: 188,
      }),
    ).toBe(216);

    // Tier 3: Universal Tail Trim on any YouTube track >= 45s even when segments = []
    expect(resolveEffectiveOutroStart([], 200, null, null)).toBe(198.2);
    // Clamps to >= lastLyricTime_thực + 4.5s so late vocals are never clipped
    expect(
      resolveEffectiveOutroStart([], 200, null, {
        status: 'synced',
        matchedDurationSec: 200,
        lastLyricTime: 195,
      }),
    ).toBe(199.5);

    // Controller executes Tier 3 Universal Tail Trim when segments = [] and restores 100% user volume!
    let liveVol = 0.85;
    let nextCalled = 0;
    const ctrl = createMvSkipController({
      getEnabled: () => true,
      isTemporarilySuspended: () => false,
      getRepeatMode: () => 'off',
      getUserAudibleVolume: () => 0.85,
      setPlayerVolume: (v) => {
        liveVol = v;
      },
      onSeek: () => {},
      onAdvanceNext: () => {
        nextCalled += 1;
      },
    });

    ctrl.setSession('UqyT8IEBkvY', 1, false);
    ctrl.setSegments([]); // Empty SponsorBlock segments!
    ctrl.setPlaying(true);

    ctrl.onProgress(198.25, 200);
    vi.advanceTimersByTime(400);
    expect(nextCalled).toBe(1);
    expect(liveVol).toBe(0.85); // 100% original volume restored immediately!

    ctrl.dispose();
  });
});
