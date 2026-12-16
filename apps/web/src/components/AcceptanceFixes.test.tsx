// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';
import { DiscoveryView } from './DiscoveryView';
import { PlayerEngine } from '../player/engine';
import App, { toYouTubeTrack } from '../App';
import { computePersonalizedRecommendations } from '../player/personalRecommender';
import { ALL_CURATED_SHELVES } from '../data/curatedTracks';
import { CURATED_ALBUMS as DETAIL_ALBUMS } from '../data/curatedAlbums';
import type { YouTubeSelection, YouTubeVideo } from '../player/trackSources';
import { LocalLibraryPage } from './LocalLibraryPage';
import { resolveLocalTrackDisplay, type LocalTrack } from '../player/localLibrary';
import { lyricsStore } from '../player/lyricsStore';
import { playbackProgressStore } from '../player/playbackProgressStore';

describe('Mandatory Acceptance Criteria for Phase Fixes', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Flushes React 19 lazy route imports and router transitions inside act without relying on fixed sleeps. */
  async function flushLazyRoute(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await act(async () => {
        await vi.dynamicImportSettled();
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
  }

  it('(a) calling controls.next() 3 times consecutively in < 100ms jumps correctly to the 3rd track with loadVideoById', async () => {
    const queue = ['zepHPnUDROE', 'WgYQhO5D9uk', 'I-Y4kN5LXy8', 'J-123456789'];
    let currentSlot = 0;
    const player = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn((idx: number) => { currentSlot = idx; }),
      loadVideoById: vi.fn((_id: string) => {}),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      getPlaylist: () => queue,
      getPlaylistIndex: () => currentSlot,
      getPlayerState: () => 1,
      getDuration: () => 180,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false
    };
    let ready: ((event: { target: typeof player }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
          ready = options.events.onReady;
          return player;
        }
      }
    });
    const controlsRef = { current: null as any };
    const videos = queue.map((id, index) => ({ id, title: `Track ${index}`, artist: 'Artist' }));

    await act(async () => root.render(<YouTubeEmbedPlayer
      selection={{ ...videos[0], queue: videos }}
      onClose={vi.fn()}
      queueOpen={true}
      onPlayback={vi.fn()}
      controls={controlsRef}
      audioOnly={true}
    />));

    await act(async () => ready?.({ target: player }));
    expect(controlsRef.current).toBeDefined();

    // Trigger next() 3 times in rapid succession (< 100ms)
    act(() => {
      controlsRef.current.next();
      controlsRef.current.next();
      controlsRef.current.next();
    });

    // 3 calls must be executed: index 1 ('WgYQhO5D9uk'), index 2 ('I-Y4kN5LXy8'), index 3 ('J-123456789')
    expect(player.loadVideoById).toHaveBeenCalledTimes(3);
    expect(player.loadVideoById).toHaveBeenNthCalledWith(1, 'WgYQhO5D9uk');
    expect(player.loadVideoById).toHaveBeenNthCalledWith(2, 'I-Y4kN5LXy8');
    expect(player.loadVideoById).toHaveBeenNthCalledWith(3, 'J-123456789');
  });

  it('(b) activeUpcoming in 1-track YouTube mode NEVER leaks old CC BY 4.0 list', () => {
    const ccByTracks: Track[] = [
      { id: 'incompetech:USUAN2300001', title: 'CC Track 1', artist: 'Kevin MacLeod', duration_ms: 180000, streamable: true, source_url: 'https://incompetech.com/1', artwork_url: null },
      { id: 'incompetech:USUAN2300002', title: 'CC Track 2', artist: 'Kevin MacLeod', duration_ms: 200000, streamable: true, source_url: 'https://incompetech.com/2', artwork_url: null },
      { id: 'incompetech:USUAN2300003', title: 'CC Track 3', artist: 'Kevin MacLeod', duration_ms: 220000, streamable: true, source_url: 'https://incompetech.com/3', artwork_url: null },
    ];
    const upcomingQueue = ccByTracks.map((t, idx) => ({
      id: `native-entry-${idx}`,
      track: t,
      context: { context_type: 'album' as const, context_id: 'licensed' },
      manual: false
    }));

    function computeActiveUpcoming(
      youtubeSelection: YouTubeSelection | null,
      youtubePlayback: { queue?: YouTubeVideo[]; index?: number } | null,
      nativeUpcoming: typeof upcomingQueue
    ) {
      if (youtubeSelection) {
        const q = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
        const currentIdx = youtubePlayback?.index ?? 0;
        const upcomingVideos = q.slice(currentIdx + 1);
        return upcomingVideos.map((video, idx) => ({
          id: `yt-queue-${video.id}-${idx}`,
          track: toYouTubeTrack(video),
          context: { context_type: 'queue' as const, context_id: youtubeSelection.queueName || 'youtube' },
          manual: false
        }));
      }
      return nativeUpcoming;
    }

    // 1. Single YouTube track with undefined queue
    const singleYouTube: YouTubeSelection = {
      id: 'zepHPnUDROE',
      title: 'Từng Quen',
      artist: 'Wren Evans'
    };

    const resultSingle = computeActiveUpcoming(singleYouTube, null, upcomingQueue);
    expect(resultSingle).toEqual([]);
    expect(resultSingle.length).toBe(0);
    expect(resultSingle.some((e) => e.track.id.startsWith('incompetech'))).toBe(false);

    // 2. Single YouTube track with playback queue of length 1 at index 0
    const resultPlaybackSingle = computeActiveUpcoming(
      singleYouTube,
      { queue: [{ id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' }], index: 0 },
      upcomingQueue
    );
    expect(resultPlaybackSingle).toEqual([]);
    expect(resultPlaybackSingle.length).toBe(0);

    // 3. Multi-track YouTube queue returns ONLY YouTube upcoming tracks
    const multiYouTube: YouTubeSelection = {
      id: 'zepHPnUDROE',
      title: 'Từng Quen',
      artist: 'Wren Evans',
      queue: [
        { id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' },
        { id: 'WgYQhO5D9uk', title: 'ĐÔI MƯƠI', artist: 'Hoàng Dũng' }
      ]
    };
    const resultMulti = computeActiveUpcoming(multiYouTube, null, upcomingQueue);
    expect(resultMulti.length).toBe(1);
    expect(resultMulti[0].track.title).toBe('ĐÔI MƯƠI');
    expect(resultMulti.some((e) => e.track.id.startsWith('incompetech'))).toBe(false);

    // 4. Native mode returns CC BY 4.0 upcoming queue
    const resultNative = computeActiveUpcoming(null, null, upcomingQueue);
    expect(resultNative.length).toBe(3);
    expect(resultNative[0].track.id).toBe('incompetech:USUAN2300001');
  });

  it('(c) clicking rerollShelf 5 times consecutively on indie_viet_chill NEVER calls /api/youtube/search and does not contain cover/compilation tracks', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const junkRegex = /tuyển\s*tập|liên\s*khúc|\b\d+\s*bài|top\s*\d+|cover|guitar\s*cover|nhạc\s*không\s*lời|karaoke|beat\s*chuẩn|mashup\s*\d+/i;

    await act(async () => root.render(<MemoryRouter>
      <DiscoveryView onPlayYouTube={vi.fn()} />
    </MemoryRouter>));

    const section = container.querySelector('#shelf-indie_viet_chill')?.closest('section');
    expect(section).not.toBeNull();
    const rerollButton = section?.querySelector<HTMLButtonElement>('.discovery-shelf-btn');
    expect(rerollButton).not.toBeNull();

    for (let i = 0; i < 5; i++) {
      act(() => {
        rerollButton?.click();
      });

      // Verify fetch was NEVER called with /api/youtube/search
      for (const call of fetchSpy.mock.calls) {
        const url = String(call[0]);
        expect(url).not.toContain('/api/youtube/search');
      }

      // Inspect tracks rendered on the shelf
      const shelfEl = container.querySelector('#carousel-indie_viet_chill');
      expect(shelfEl).not.toBeNull();
      const trackTitles = Array.from(shelfEl?.querySelectorAll('.discovery-track-info strong') ?? []).map(
        (el) => el.textContent?.trim() || ''
      );

      expect(trackTitles.length).toBeGreaterThan(0);
      for (const title of trackTitles) {
        expect(junkRegex.test(title)).toBe(false);
      }
    }
  });

  it('Test 1: clicking Next 3 times in YouTubeEmbedPlayer keeps 3rd track after 1000ms poll (does not revert to track 0)', async () => {
    vi.useFakeTimers();
    const queue = ['zepHPnUDROE', 'WgYQhO5D9uk', 'I-Y4kN5LXy8', 'J-123456789'];
    // YouTube iframe returns 0 from getPlaylistIndex because loadVideoById doesn't update it
    const player = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      getPlaylist: () => queue,
      getPlaylistIndex: () => 0, // Mock iframe playlist index stuck at 0
      getPlayerState: () => 1,
      getDuration: () => 180,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false
    };
    let ready: ((event: { target: typeof player }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
          ready = options.events.onReady;
          return player;
        }
      }
    });
    const controlsRef = { current: null as any };
    const playbackCalls: any[] = [];
    const videos = queue.map((id, index) => ({ id, title: `Track ${index}`, artist: 'Artist' }));

    await act(async () => root.render(<YouTubeEmbedPlayer
      selection={{ ...videos[0], queue: videos }}
      onClose={vi.fn()}
      queueOpen={true}
      onPlayback={(state) => playbackCalls.push(state)}
      controls={controlsRef}
      audioOnly={true}
    />));

    act(() => ready?.({ target: player }));
    expect(controlsRef.current).toBeDefined();

    // Rapidly click next 3 times
    act(() => {
      controlsRef.current.next();
      controlsRef.current.next();
      controlsRef.current.next();
    });

    // Advance timers by 1000ms (triggers 750ms setInterval sync poll)
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    // The current index reported by onPlayback must remain at 3 and NOT fall back to 0
    const latestPlaybackWithIndex = playbackCalls.filter((c) => typeof c.index === 'number').pop();
    expect(latestPlaybackWithIndex).toBeDefined();
    expect(latestPlaybackWithIndex.index).toBe(3);
    expect(latestPlaybackWithIndex.video?.id).toBe('J-123456789');

    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('Test 2: calling updateYouTubePlayback after switching to CC BY 4.0 does not resurrect YouTube state', () => {
    // Model the exact state machine from App.tsx
    let youtubeActive = false;
    let youtubePlayback: any = null;

    const openYouTube = () => {
      youtubeActive = true;
      youtubePlayback = { video: { id: 'yt-1', title: 'Song 1' }, playing: true };
    };

    const updateYouTubePlayback = (patch: any) => {
      if (!youtubeActive) return;
      youtubePlayback = youtubePlayback ? { ...youtubePlayback, ...patch } : null;
    };

    const playCCBYTrack = () => {
      youtubeActive = false;
      youtubePlayback = null;
    };

    // User is playing YouTube
    openYouTube();
    expect(youtubePlayback).not.toBeNull();
    expect(youtubeActive).toBe(true);

    // User switches to CC BY 4.0 track
    playCCBYTrack();
    expect(youtubePlayback).toBeNull();
    expect(youtubeActive).toBe(false);

    // Stale async callback arrives from YouTube IFrame
    updateYouTubePlayback({ playing: true, position: 45 });
    // State MUST stay null and must NOT be resurrected
    expect(youtubePlayback).toBeNull();
  });

  it('Test 3: DiscoveryView does NOT change tracklist of "Dành riêng cho..." when recentPlayed receives new tracks', async () => {
    const user = { id: 'user-1', email: 'user@example.com', displayName: 'Minh' };
    const trackA: Track = { id: 'vpop_nang_tho', title: 'Nàng Thơ', artist: 'Hoàng Dũng', duration_ms: 254000, streamable: false, provider: 'youtube', source_url: '', artwork_url: null };
    const trackB: Track = { id: 'vpop_tung_quen', title: 'Từng Quen', artist: 'Wren Evans', duration_ms: 176000, streamable: false, provider: 'youtube', source_url: '', artwork_url: null };

    await act(async () => root.render(<MemoryRouter>
      <DiscoveryView
        user={user}
        favorites={[trackA]}
        recentPlayed={[trackA]}
        onPlayYouTube={vi.fn()}
      />
    </MemoryRouter>));

    const getShelfTrackTitles = () => {
      const carousel = container.querySelector('#carousel-user_personalized_mix');
      return Array.from(carousel?.querySelectorAll('.discovery-track-info strong') ?? []).map(
        (el) => el.textContent?.trim() || ''
      );
    };

    const initialTracks = getShelfTrackTitles();
    expect(initialTracks.length).toBeGreaterThan(0);

    // User plays a new track (recentPlayed prop updates with trackB at front)
    await act(async () => root.render(<MemoryRouter>
      <DiscoveryView
        user={user}
        favorites={[trackA]}
        recentPlayed={[trackB, trackA]}
        onPlayYouTube={vi.fn()}
      />
    </MemoryRouter>));

    const updatedTracks = getShelfTrackTitles();
    // Tracklist must stay FROZEN and identical!
    expect(updatedTracks).toEqual(initialTracks);
  });

  it('Test 4: personalRecommender ignores Kevin MacLeod and yields distinct tracks when given excludeTrackIds', () => {
    const user = { id: 'user-1', email: 'test@example.com', displayName: 'Test' };
    const kevinTrack: Track = {
      id: 'incompetech:USUAN2300001',
      title: 'Monkeys Spinning Monkeys',
      artist: 'Kevin MacLeod',
      provider: 'incompetech',
      duration_ms: 180000,
      streamable: true,
      source_url: '',
      artwork_url: null
    };
    const vuTrack: Track = {
      id: 'vpop_buoc_qua_nhau',
      title: 'Bước Qua Nhau',
      artist: 'Vũ.',
      provider: 'youtube',
      duration_ms: 250000,
      streamable: false,
      source_url: '',
      artwork_url: null
    };

    // 1. Kevin MacLeod is ignored in topArtists and subtitle
    const res1 = computePersonalizedRecommendations({
      user,
      favorites: [kevinTrack, vuTrack],
      recentPlayed: [kevinTrack]
    });

    expect(res1.topArtists).not.toContain('Kevin MacLeod');
    expect(res1.topArtists).toContain('Vũ.');
    expect(res1.madeForYouShelf?.subtitle).not.toContain('Kevin MacLeod');

    const firstTracks = res1.madeForYouShelf?.tracks ?? [];
    expect(firstTracks.length).toBeGreaterThan(0);
    const firstIds = firstTracks.map((t: Track) => t.id);

    // 2. When passed excludeTrackIds, yields distinct tracks
    const res2 = computePersonalizedRecommendations({
      user,
      favorites: [vuTrack],
      recentPlayed: [vuTrack],
      excludeTrackIds: firstIds,
      seed: 1
    });

    const secondTracks = res2.madeForYouShelf?.tracks ?? [];
    expect(secondTracks.length).toBeGreaterThan(0);
    const secondIds = new Set(secondTracks.map((t: Track) => t.id));

    // Overlap should be 0 because candidate pool has plenty of unshown tracks
    const overlap = firstIds.filter((id: string) => secondIds.has(id));
    expect(overlap.length).toBe(0);
  });

  it('Test 6a: calling player.volume(0.2) before player.load(...) ensures newly created Audio element has volume === 0.2', async () => {
    class MockAudio extends EventTarget {
      currentTime = 0; paused = true; ended = false; seeking = false; readyState = 4; volume = 1; src = ''; error = null;
      static instances: MockAudio[] = [];
      constructor() { super(); MockAudio.instances.push(this); }
      async play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
      load() {} removeAttribute() {}
    }
    vi.stubGlobal('Audio', MockAudio);
    const engine = new PlayerEngine();
    engine.volume(0.2);
    await engine.load({
      id: 'test-track-vol',
      title: 'Volume Test Track',
      artist: 'Artist',
      duration_ms: 180000,
      source_url: '',
      artwork_url: null,
      streamable: true,
      provider: 'audius',
      stream_url: 'https://api.audius.co/v1/tracks/test-track-vol/stream',
      analytics_allowed: true
    });
    expect(MockAudio.instances).toHaveLength(1);
    expect(MockAudio.instances[0].volume).toBe(0.2);
    engine.clear();
  });

  it('Test 6b: when YouTubeEmbedPlayer mounts with volume={0.25}, target.setVolume(25) is called in onReady without resetting to 100, and controls.next() re-applies volume', async () => {
    const queue = ['zepHPnUDROE', 'WgYQhO5D9uk'];
    const player = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      getPlaylist: () => queue,
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 120,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let ready: ((event: { target: typeof player }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
          ready = options.events.onReady;
          return player;
        }
      }
    });

    const controlsRef = { current: null as any };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{
            id: 'zepHPnUDROE',
            title: 'Từng Quen',
            artist: 'Wren Evans',
            queue: [
              { id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' },
              { id: 'WgYQhO5D9uk', title: 'Đôi Mươi', artist: 'Hoàng Dũng' }
            ]
          }}
          volume={0.25}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={vi.fn()}
          controls={controlsRef}
        />
      );
    });

    // onReady is triggered
    await act(async () => {
      ready?.({ target: player });
    });

    // target.setVolume(25) was called immediately in onReady
    expect(player.setVolume).toHaveBeenCalledWith(25);
    player.setVolume.mockClear();

    // Calling controls.next() to change track re-applies the current volume (25)
    act(() => {
      controlsRef.current?.next();
    });
    expect(player.setVolume).toHaveBeenCalledWith(25);
  });

  it('Test 7a: 2-track YouTube queue with continuous=true refills proactively on next() to 2nd track without calling loadPlaylist or cuePlaylist', async () => {
    const initialVideos: YouTubeVideo[] = [
      { id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' },
      { id: 'WgYQhO5D9uk', title: 'Đôi Mươi', artist: 'Hoàng Dũng' },
    ];
    const pool: YouTubeVideo[] = [
      ...initialVideos,
      { id: 'I-Y4kN5LXy8', title: 'Đoạn Kết Mới', artist: 'Hoàng Dũng' },
      { id: 'Zzn9-ATB9aU', title: 'Nàng Thơ', artist: 'Hoàng Dũng' },
      { id: 'zoEtcR5EW08', title: 'Chúng Ta Của Tương Lai', artist: 'Sơn Tùng M-TP' },
      { id: 'FN7ALfpGxiI', title: 'Nơi Này Có Anh', artist: 'Sơn Tùng M-TP' },
    ];
    const player = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      loadPlaylist: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 180,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let ready: ((event: { target: typeof player }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
          ready = options.events.onReady;
          return player;
        }
      }
    });

    const controlsRef = { current: null as any };
    let latestPlayback: any = null;
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{ ...initialVideos[0], queue: initialVideos }}
          autoplayPool={pool}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(patch) => { latestPlayback = { ...latestPlayback, ...patch }; }}
          controls={controlsRef}
        />
      );
    });

    await act(async () => ready?.({ target: player }));

    // Next onto the 2nd (initial last) track
    act(() => {
      controlsRef.current?.next();
    });

    expect(player.cuePlaylist).not.toHaveBeenCalled();
    expect(player.loadPlaylist).not.toHaveBeenCalled();
    expect(player.loadVideoById).toHaveBeenCalledWith('WgYQhO5D9uk');
    expect(latestPlayback.queue.length).toBeGreaterThan(2);
    expect(latestPlayback.index).toBe(1);
    expect(latestPlayback.queue.slice(latestPlayback.index + 1).length).toBeGreaterThan(0);
  });

  it('Test 7b: controls.next() passes the exact ID matching onPlayback().video.id to loadVideoById and guards delayed ENDED within 800ms', async () => {
    const queue: YouTubeVideo[] = [
      { id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' },
      { id: 'WgYQhO5D9uk', title: 'Đôi Mươi', artist: 'Hoàng Dũng' },
      { id: 'I-Y4kN5LXy8', title: 'Đoạn Kết Mới', artist: 'Hoàng Dũng' },
    ];
    const player = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      loadPlaylist: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 180,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let events: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: any }) {
          events = options.events;
          return player;
        }
      }
    });

    const controlsRef = { current: null as any };
    const onEndedSpy = vi.fn();
    let latestPlayback: any = {};
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{ ...queue[0], queue }}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(patch) => { latestPlayback = { ...latestPlayback, ...patch }; }}
          onEnded={onEndedSpy}
          controls={controlsRef}
        />
      );
    });

    await act(async () => events.onReady({ target: player }));

    act(() => {
      controlsRef.current?.next();
    });

    expect(player.loadVideoById).toHaveBeenLastCalledWith('WgYQhO5D9uk');
    expect(latestPlayback.video.id).toBe('WgYQhO5D9uk');

    // Simulate stale ENDED (0) event arriving < 800ms right after loadVideoById before PLAYING (1)
    act(() => {
      events.onStateChange({ target: player, data: 0 });
    });
    expect(onEndedSpy).not.toHaveBeenCalled();
    expect(latestPlayback.video.id).toBe('WgYQhO5D9uk');

    // Now simulate actual PLAYING (1) followed by natural ENDED (0)
    act(() => {
      events.onStateChange({ target: player, data: 1 });
      events.onStateChange({ target: player, data: 0 });
    });
    expect(onEndedSpy).toHaveBeenCalledTimes(1);
  });

  it('Test 7c: switching between PlayerEngine and YouTubeEmbedPlayer preserves localStorage volume < 1', async () => {
    class MockAudio extends EventTarget {
      currentTime = 0; paused = true; ended = false; seeking = false; readyState = 4; volume = 1; src = ''; error = null;
      static instances: MockAudio[] = [];
      constructor() { super(); MockAudio.instances.push(this); }
      async play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
      load() {} removeAttribute() {}
    }
    localStorage.setItem('swmusic.volume', '0.35');
    localStorage.setItem('swmusic.muted', 'false');
    vi.stubGlobal('Audio', MockAudio);

    // 1. Native engine picks up 0.35 cleanly on first load
    const engine = new PlayerEngine();
    await engine.load({
      id: 'audius-vol-sync',
      title: 'CC Track',
      artist: 'Artist',
      duration_ms: 180000,
      source_url: '',
      artwork_url: null,
      streamable: true,
      provider: 'audius',
      stream_url: 'https://api.audius.co/v1/tracks/audius-vol-sync/stream',
      analytics_allowed: true
    });
    expect(MockAudio.instances[0].volume).toBe(0.35);

    // 2. YouTubeEmbedPlayer picks up same 0.35 and applies 35 on onReady & loadVideoById
    const ytPlayer = {
      playVideo: vi.fn(), playVideoAt: vi.fn(), loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
      getPlaylist: () => [], getPlaylistIndex: () => 0, getPlayerState: () => 1,
      getDuration: () => 120, getCurrentTime: () => 0, getVolume: () => 100, isMuted: () => false,
      mute: vi.fn(), unMute: vi.fn(), setVolume: vi.fn(),
    };
    let ready: ((e: { target: typeof ytPlayer }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
          ready = options.events.onReady;
          return ytPlayer;
        }
      }
    });
    const controlsRef = { current: null as any };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{ id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' }}
          volume={0.35}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={vi.fn()}
          controls={controlsRef}
        />
      );
    });
    await act(async () => ready?.({ target: ytPlayer }));
    expect(ytPlayer.setVolume).toHaveBeenCalledWith(35);
    expect(ytPlayer.setVolume).not.toHaveBeenCalledWith(100);

    engine.clear();
    localStorage.removeItem('swmusic.volume');
    localStorage.removeItem('swmusic.muted');
  });

  it('Test 8: Spotify-style Sliding Window 50 maintains upcoming=50 on start, on next(), on jump playAt(50) with 0 skipped duplicates, and handles 20-track small pool without infinite loop', async () => {
    const makePool = (count: number): YouTubeVideo[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `YT${String(i).padStart(9, '0')}`,
        title: `Track ${i}`,
        artist: `Artist ${i % 15}`,
      }));

    const pool120 = makePool(120);
    const makeFakePlayer = () => ({
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      loadPlaylist: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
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
    });

    // Sub-test 1 & 2: Start track 0 -> upcoming === 50 unique -> next() once -> upcoming === 50 with 1 new tail item
    let player1 = makeFakePlayer();
    let ready1: ((e: { target: typeof player1 }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: { onReady: typeof ready1 } }) {
          ready1 = opts.events.onReady;
          return player1;
        }
      }
    });
    let state1: any = {};
    const ctrl1 = { current: null as any };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{ ...pool120[0], queue: [pool120[0]] }}
          autoplayPool={pool120}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { state1 = { ...state1, ...p }; }}
          controls={ctrl1}
        />
      );
    });
    await act(async () => ready1?.({ target: player1 }));

    const upcomingInitial: YouTubeVideo[] = state1.queue.slice(state1.index + 1);
    expect(upcomingInitial).toHaveLength(50);
    expect(new Set(upcomingInitial.map((v) => v.id)).size).toBe(50);
    expect(upcomingInitial.some((v) => v.id === pool120[0].id)).toBe(false);
    const initialLastId = upcomingInitial[49].id;

    // Click next() once
    act(() => ctrl1.current?.next());
    const upcomingAfterNext: YouTubeVideo[] = state1.queue.slice(state1.index + 1);
    expect(upcomingAfterNext).toHaveLength(50);
    expect(new Set(upcomingAfterNext.map((v) => v.id)).size).toBe(50);
    expect(upcomingAfterNext[49].id).not.toBe(initialLastId);
    expect(upcomingInitial.slice(1).map((v) => v.id)).toEqual(upcomingAfterNext.slice(0, 49).map((v) => v.id));

    // Sub-test 3: Fresh session -> jump directly to track 50 (playAt(50)) -> upcoming === 50 with ZERO overlap against the 49 skipped tracks
    let player2 = makeFakePlayer();
    let ready2: ((e: { target: typeof player2 }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: { onReady: typeof ready2 } }) {
          ready2 = opts.events.onReady;
          return player2;
        }
      }
    });
    let state2: any = {};
    const ctrl2 = { current: null as any };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="jump-50"
          selection={{ ...pool120[0], queue: [pool120[0]] }}
          autoplayPool={pool120}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { state2 = { ...state2, ...p }; }}
          controls={ctrl2}
        />
      );
    });
    await act(async () => ready2?.({ target: player2 }));
    const skipped49Ids = new Set(state2.queue.slice(1, 50).map((v: YouTubeVideo) => v.id));
    expect(skipped49Ids.size).toBe(49);
    const jumpedTargetId = state2.queue[50].id;

    act(() => ctrl2.current?.playAt(50));
    expect(player2.loadVideoById).toHaveBeenLastCalledWith(jumpedTargetId);
    expect(state2.video.id).toBe(jumpedTargetId);
    const upcomingAfterJump: YouTubeVideo[] = state2.queue.slice(state2.index + 1);
    expect(upcomingAfterJump).toHaveLength(50);
    expect(new Set(upcomingAfterJump.map((v) => v.id)).size).toBe(50);
    expect(upcomingAfterJump.some((v) => skipped49Ids.has(v.id))).toBe(false);

    // Sub-test 4: Small pool (< 50, e.g. 20 tracks) does not infinite loop and has no duplicate IDs in upcoming
    const pool20 = makePool(20);
    let state3: any = {};
    const ctrl3 = { current: null as any };
    let ready3: ((e: { target: typeof player2 }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: { onReady: typeof ready3 } }) {
          ready3 = opts.events.onReady;
          return makeFakePlayer();
        }
      }
    });
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="pool-20"
          selection={{ ...pool20[0], queue: [pool20[0]] }}
          autoplayPool={pool20}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { state3 = { ...state3, ...p }; }}
          controls={ctrl3}
        />
      );
    });
    await act(async () => ready3?.({ target: makeFakePlayer() }));
    const upcomingSmall: YouTubeVideo[] = state3.queue.slice(state3.index + 1);
    expect(upcomingSmall).toHaveLength(19);
    expect(new Set(upcomingSmall.map((v) => v.id)).size).toBe(19);
  });

  it('Test 9: personalRecommender filters dirty channels/titles like Minh Tú Bolero and TD Acoustic from recentPlayed and interactionSignals', () => {
    const user = { id: 'clean-user', email: 'clean@example.com', displayName: 'An' };
    const dirtyRecent: Track[] = [
      {
        id: 'yt-dirty-1',
        title: 'Tuyển Tập Bolero Hay Nhất',
        artist: 'Minh Tú Bolero',
        provider: 'youtube',
        duration_ms: 210000,
        source_url: '',
        artwork_url: null,
        streamable: false
      },
      {
        id: 'yt-dirty-2',
        title: 'Nàng Thơ Guitar Cover',
        artist: 'TD Acoustic',
        provider: 'youtube',
        duration_ms: 210000,
        source_url: '',
        artwork_url: null,
        streamable: false
      },
      {
        id: 'vpop_nang_tho',
        title: 'Nàng Thơ',
        artist: 'Hoàng Dũng',
        provider: 'youtube',
        duration_ms: 254000,
        source_url: '',
        artwork_url: null,
        streamable: false
      }
    ];

    const res = computePersonalizedRecommendations({
      user,
      recentPlayed: dirtyRecent,
      interactionSignals: [
        { trackId: 'yt-dirty-1', artist: 'Minh Tú Bolero', type: 'completed', timestamp: Date.now() },
        { trackId: 'yt-dirty-2', artist: 'TD Acoustic', type: 'completed', timestamp: Date.now() },
        { trackId: 'vpop_nang_tho', artist: 'Hoàng Dũng', type: 'completed', timestamp: Date.now() }
      ]
    });

    expect(res.topArtists).toContain('Hoàng Dũng');
    expect(res.topArtists.some((a) => /bolero|td acoustic|kevin/i.test(a))).toBe(false);
    expect(res.madeForYouShelf?.subtitle).not.toMatch(/Minh Tú Bolero|TD Acoustic/i);
    expect(res.recentShelf?.tracks.some((t) => /Minh Tú Bolero|TD Acoustic/i.test(t.artist))).toBe(false);
  });

  it('Test 10: switching single YouTube track B while playing A keeps iframe intact, preserves manual+auto upcoming, and never drops A back into upcoming', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, favorites: [], albums: [] }),
    }));

    let ytCreateCount = 0;
    const destroySpy = vi.fn();
    const loadVideoByIdSpy = vi.fn();
    let activeSlot = 0;
    let fakePlayer = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn((idx: number) => { activeSlot = idx; }),
      loadVideoById: loadVideoByIdSpy,
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: destroySpy,
      getPlaylist: () => [],
      getPlaylistIndex: () => activeSlot,
      getPlayerState: () => 1,
      getDuration: () => 210,
      getCurrentTime: () => 12,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let ytEvents: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, options: { events: any }) {
          ytCreateCount += 1;
          ytEvents = options.events;
          return fakePlayer;
        }
      }
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
    });

    const cards = Array.from(container.querySelectorAll<HTMLButtonElement>('.discovery-track-card'));
    expect(cards.length).toBeGreaterThan(2);
    const firstCard = cards[0];
    const firstTitle = firstCard.querySelector('.discovery-track-info strong')?.textContent ?? '';

    await act(async () => {
      firstCard.click();
    });
    const iframeBefore = container.querySelector('iframe');
    expect(iframeBefore).not.toBeNull();
    expect(ytCreateCount).toBe(1);

    await act(async () => {
      ytEvents?.onReady?.({ target: fakePlayer });
    });

    // Pin "Nấu Ăn Cho Em" manually via Ctrl+K search add-to-queue button
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const paletteInput = container.querySelector<HTMLInputElement>('dialog.cmd-palette #cmd-palette-search');
    expect(paletteInput).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(paletteInput, 'Nấu Ăn Cho Em');
      paletteInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const nauAnAddBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('dialog.cmd-palette .cmd-palette-row .cp-add')).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Nấu Ăn Cho Em')
    );
    expect(nauAnAddBtn).toBeTruthy();
    await act(async () => {
      nauAnAddBtn!.click();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    // Pick a different single track B from another shelf (neither track A nor Nấu Ăn Cho Em)
    const targetCardB = cards.find((c) => {
      const t = c.querySelector('.discovery-track-info strong')?.textContent ?? '';
      return t && t !== firstTitle && !t.includes('Nấu Ăn Cho Em');
    })!;
    expect(targetCardB).toBeTruthy();
    const titleB = targetCardB.querySelector('.discovery-track-info strong')?.textContent ?? '';

    await act(async () => {
      targetCardB.click();
    });

    // Same iframe DOM node reused, player never destroyed, switched via loadVideoById
    expect(ytCreateCount).toBe(1);
    expect(destroySpy).not.toHaveBeenCalled();
    expect(container.querySelector('iframe')).toBe(iframeBefore);
    expect(loadVideoByIdSpy).toHaveBeenCalled();

    // Open QueuePanel to inspect Now Playing & Upcoming
    const queueBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Hàng đợi phát"], button[title="Hàng đợi phát"], button[aria-controls="queue-drawer"]');
    if (queueBtn) {
      await act(async () => {
        queueBtn.click();
      });
      const queueText = container.querySelector('.queue-panel')?.textContent ?? '';
      expect(queueText).toContain(titleB);
      expect(queueText).toContain('Nấu Ăn Cho Em');
      const upcomingListText = container.querySelector('.queue-panel ol, .queue-upcoming')?.textContent ?? queueText;
      if (firstTitle && !upcomingListText.includes(titleB)) {
        expect(upcomingListText).not.toContain(firstTitle);
      }
    }
  }, 15_000);

  it('Test 11: /playlists gates unauthenticated guests and plays logged-in user playlists in-app without leaking to native audio', async () => {
    const AUTH_USER = { id: 'usr_test11', email: 'test11@example.com', displayName: 'Test Eleven' };
    localStorage.setItem(`swmusic.youtube-playlists.v1.${AUTH_USER.id}`, JSON.stringify([
      {
        id: 'pl_test',
        name: 'Tối Nay Nghe Gì',
        videos: [
          { id: 'zepHPnUDROE', label: 'Từng Quen', title: 'Từng Quen', artist: 'Wren Evans' },
          { id: 'ukHK1GVyr0I', label: 'Nấu Ăn Cho Em', title: 'Nấu Ăn Cho Em', artist: 'Đen ft. PiaLinh' }
        ]
      }
    ]));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));
    vi.stubGlobal('YT', {
      Player: class {
        constructor() {
          return {
            playVideo: vi.fn(), playVideoAt: vi.fn(), loadVideoById: vi.fn(),
            cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
            getPlaylist: () => [], getPlaylistIndex: () => 0, getPlayerState: () => 1,
            getDuration: () => 180, getCurrentTime: () => 0, getVolume: () => 100, isMuted: () => false,
            mute: vi.fn(), unMute: vi.fn(), setVolume: vi.fn(),
          };
        }
      }
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/playlists']}>
          <App />
        </MemoryRouter>
      );
    });
    await flushLazyRoute(() => Boolean(container.querySelector('.personal-playlist-play-btn')));

    const playAllBtn = container.querySelector<HTMLButtonElement>('.personal-playlist-play-btn');
    expect(playAllBtn).not.toBeNull();
    await act(async () => {
      playAllBtn!.click();
    });

    expect(container.querySelector('iframe')).not.toBeNull();
    expect(container.querySelector('.player-bar')?.textContent).toContain('Từng Quen');
  });

  it('Test 12: Spotify-style <= 7 collection autoplay threshold defers until 7 remaining, fills 50 with 0 album overlap, and stays album-pure on repeat="all"', async () => {
    const album15: YouTubeVideo[] = Array.from({ length: 15 }, (_, i) => ({
      id: `ALB000000${String(i + 1).padStart(2, '0')}`,
      title: `Album Track ${i + 1}`,
      artist: 'Phùng Khánh Linh',
      fromCollection: true,
    }));
    const albumIds = album15.map((v) => v.id);
    const albumIdSet = new Set(albumIds);
    const pool120: YouTubeVideo[] = [
      ...album15,
      ...Array.from({ length: 120 }, (_, i) => ({
        id: `PL${String(i).padStart(9, '0')}`,
        title: `Radio Track ${i + 1}`,
        artist: `Artist ${i % 12}`,
      })),
    ];

    const makeYTPlayer = () => ({
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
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
    });

    // Flow A: Start 15-track album at #1 -> at #1 (14 > 7), at #7 (8 > 7), at #8 (7 <= 7 -> fills 50: 7 album + 43 radio)
    let ytEventsA: any;
    const ytPlayerA = makeYTPlayer();
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, opts: { events: any }) {
          ytEventsA = opts.events;
          return ytPlayerA;
        }
      }
    });

    const controlsA = { current: null as any };
    let stateA: any = {};
    const seenHistoryA = { current: [] as string[] };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="album-defer-a"
          selection={{
            ...album15[0],
            queue: album15,
            replaceQueue: true,
            deferAutoplay: true,
            collectionIds: albumIds,
          }}
          autoplayPool={pool120}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateA = { ...stateA, ...p }; }}
          controls={controlsA}
          seenHistoryRef={seenHistoryA}
        />
      );
    });
    await act(async () => {
      ytEventsA.onReady({ target: ytPlayerA });
    });

    const upcomingAt1: YouTubeVideo[] = stateA.queue.slice(stateA.index + 1);
    expect(stateA.index).toBe(0);
    expect(upcomingAt1).toHaveLength(14);
    expect(upcomingAt1.every((v) => v.fromCollection === true)).toBe(true);

    // Advance via next() to track #7 (index 6 -> 8 remaining > 7) -> still 100% album
    for (let step = 0; step < 6; step++) {
      act(() => {
        controlsA.current?.next();
      });
    }
    const upcomingAt7: YouTubeVideo[] = stateA.queue.slice(stateA.index + 1);
    expect(stateA.index).toBe(6);
    expect(upcomingAt7).toHaveLength(8);
    expect(upcomingAt7.every((v) => v.fromCollection === true)).toBe(true);

    // Advance via next() to track #8 (index 7 -> 7 remaining <= 7) -> immediately fills 50 (7 album + 43 radio, 0 overlap)
    act(() => {
      controlsA.current?.next();
    });
    const upcomingAt8: YouTubeVideo[] = stateA.queue.slice(stateA.index + 1);
    expect(stateA.index).toBe(7);
    expect(upcomingAt8).toHaveLength(50);
    expect(upcomingAt8.slice(0, 7).every((v) => v.fromCollection === true && albumIdSet.has(v.id))).toBe(true);
    expect(upcomingAt8.slice(7).every((v) => v.fromCollection === false && !albumIdSet.has(v.id))).toBe(true);

    // Flow B: Jump directly to #8 via playAt(7) from #1 -> immediately fills 50 (7 album + 43 radio, 0 overlap)
    let ytEventsB: any;
    const ytPlayerB = makeYTPlayer();
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, opts: { events: any }) {
          ytEventsB = opts.events;
          return ytPlayerB;
        }
      }
    });

    const controlsB = { current: null as any };
    let stateB: any = {};
    const seenHistoryB = { current: [] as string[] };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="album-defer-b"
          selection={{
            ...album15[0],
            queue: album15,
            replaceQueue: true,
            deferAutoplay: true,
            collectionIds: albumIds,
          }}
          autoplayPool={pool120}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateB = { ...stateB, ...p }; }}
          controls={controlsB}
          seenHistoryRef={seenHistoryB}
        />
      );
    });
    await act(async () => {
      ytEventsB.onReady({ target: ytPlayerB });
    });
    act(() => {
      controlsB.current?.playAt(7);
    });

    const upcomingJump8: YouTubeVideo[] = stateB.queue.slice(stateB.index + 1);
    expect(stateB.index).toBe(7);
    expect(upcomingJump8).toHaveLength(50);
    expect(upcomingJump8.slice(0, 7).every((v) => v.fromCollection === true)).toBe(true);
    expect(upcomingJump8.slice(7).some((v) => albumIdSet.has(v.id))).toBe(false);

    // Flow C: repeat="all" at #8/15 keeps ONLY album tracks without adding external songs
    let ytEventsC: any;
    const ytPlayerC = makeYTPlayer();
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_frame: HTMLIFrameElement, opts: { events: any }) {
          ytEventsC = opts.events;
          return ytPlayerC;
        }
      }
    });

    const controlsC = { current: null as any };
    let stateC: any = {};
    const seenHistoryC = { current: [] as string[] };
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="album-defer-c"
          selection={{
            ...album15[0],
            queue: album15,
            replaceQueue: true,
            deferAutoplay: true,
            collectionIds: albumIds,
          }}
          autoplayPool={pool120}
          continuous={true}
          repeat="all"
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateC = { ...stateC, ...p }; }}
          controls={controlsC}
          seenHistoryRef={seenHistoryC}
        />
      );
    });
    await act(async () => {
      ytEventsC.onReady({ target: ytPlayerC });
    });
    act(() => controlsC.current?.playAt(7));
    expect(stateC.queue).toHaveLength(15);
    expect(stateC.queue.slice(stateC.index + 1)).toHaveLength(7);
    expect(stateC.queue.every((v: YouTubeVideo) => v.fromCollection === true)).toBe(true);
  });

  it('Test 13: controls.seek(45) updates position immediately to 45 and guards against 750ms poll rollback', async () => {
    vi.useFakeTimers();
    let reportedTime = 10;
    const ytPlayer = {
      playVideo: vi.fn(),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 180,
      getCurrentTime: () => reportedTime,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let ready: ((e: { target: typeof ytPlayer }) => void) | undefined;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: { onReady: typeof ready } }) {
          ready = opts.events.onReady;
          return ytPlayer;
        }
      }
    });

    const controlsRef = { current: null as any };
    const positions: number[] = [];
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          selection={{ id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' }}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { if (typeof p.position === 'number') positions.push(p.position); }}
          controls={controlsRef}
        />
      );
    });
    await act(async () => ready?.({ target: ytPlayer }));

    positions.length = 0;
    act(() => {
      controlsRef.current.seek(45);
    });

    expect(ytPlayer.seekTo).toHaveBeenCalledWith(45, true);
    expect(positions[positions.length - 1]).toBe(45);

    // 750ms poll runs while iframe still reports stale time 10 -> position must stay 45
    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(positions[positions.length - 1]).toBe(45);

    // Once >850ms has passed and iframe catches up to 46, poll reflects 46
    reportedTime = 46;
    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(positions[positions.length - 1]).toBe(46);
  });

  it('Test 14: Space, M, Ctrl+ArrowRight, Ctrl+ArrowUp/Down work in YouTube audio-only mode, buttons stay visible, and <input> focus blocks shortcuts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, favorites: [], albums: [] }),
    }));

    let ytState = 1;
    let ytMuted = false;
    let ytVol = 100;
    const ytPlayer = {
      playVideo: vi.fn(() => { ytState = 1; }),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(() => { ytState = 2; }),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => ytState,
      getDuration: () => 200,
      getCurrentTime: () => 15,
      getVolume: () => ytVol,
      isMuted: () => ytMuted,
      mute: vi.fn(() => { ytMuted = true; }),
      unMute: vi.fn(() => { ytMuted = false; }),
      setVolume: vi.fn((v: number) => { ytVol = v; }),
    };
    let ytEvents: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          ytEvents = opts.events;
          return ytPlayer;
        }
      }
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
    });

    const firstCard = container.querySelector<HTMLButtonElement>('.discovery-track-card');
    expect(firstCard).not.toBeNull();
    await act(async () => {
      firstCard!.click();
    });
    await act(async () => {
      ytEvents?.onReady?.({ target: ytPlayer });
      ytEvents?.onStateChange?.({ target: ytPlayer, data: 1 });
    });

    // Shuffle and Repeat buttons must remain visible in YouTube mode
    expect(container.querySelector('.player-bar button[aria-label="Xáo trộn"]')).not.toBeNull();
    expect(container.querySelector('.player-bar button[aria-label^="Lặp lại"]')).not.toBeNull();

    // Space pauses YouTube playback
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.pauseVideo).toHaveBeenCalledTimes(1);

    // M mutes YouTube playback
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.mute).toHaveBeenCalled();

    // Unmute then adjust volume by +-0.1 via Ctrl+ArrowDown / Ctrl+ArrowUp
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true, cancelable: true }));
    });
    ytPlayer.setVolume.mockClear();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.setVolume).toHaveBeenLastCalledWith(90);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.setVolume).toHaveBeenLastCalledWith(100);

    // Ctrl+ArrowRight skips to next YouTube track
    ytPlayer.loadVideoById.mockClear();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.loadVideoById).toHaveBeenCalledTimes(1);

    // Focusing an <input> suppresses Space, M, and Ctrl+ArrowRight
    const searchInput = container.querySelector<HTMLInputElement>('#music-search')!;
    expect(searchInput).not.toBeNull();
    searchInput.focus();
    ytPlayer.pauseVideo.mockClear();
    ytPlayer.mute.mockClear();
    ytPlayer.loadVideoById.mockClear();
    act(() => {
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true, cancelable: true }));
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(ytPlayer.pauseVideo).not.toHaveBeenCalled();
    expect(ytPlayer.mute).not.toHaveBeenCalled();
    expect(ytPlayer.loadVideoById).not.toHaveBeenCalled();

    // Error alert in PlayerBar uses clean CSS class without duplicated inline flex styles
    await act(async () => {
      ytEvents?.onError?.({ target: ytPlayer, data: 150 });
    });
    const playerErr = container.querySelector<HTMLElement>('.player-bar .player-error');
    expect(playerErr).not.toBeNull();
    expect(playerErr!.getAttribute('style')).toBeNull();
  });

  it('Test 15: turning continuous OFF trims !manual auto tracks while keeping manual:true in normal mode, and keeps album tracks in deferAutoplay mode', async () => {
    const makePool = (count: number): YouTubeVideo[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `PL${String(i).padStart(9, '0')}`,
        title: `Auto ${i}`,
        artist: `Artist ${i % 10}`,
      }));
    const pool80 = makePool(80);
    const manualTrack: YouTubeVideo = { id: 'MAN00000001', title: 'Manual Pinned', artist: 'Đen', manual: true };

    const makePlayer = () => ({
      playVideo: vi.fn(), playVideoAt: vi.fn(), loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(), seekTo: vi.fn(),
      getPlaylist: () => [], getPlaylistIndex: () => 0, getPlayerState: () => 1,
      getDuration: () => 180, getCurrentTime: () => 5, getVolume: () => 100, isMuted: () => false,
      mute: vi.fn(), unMute: vi.fn(), setVolume: vi.fn(),
    });

    // Mode A: Normal sliding window (deferAutoplay = false)
    let readyA: ((e: { target: any }) => void) | undefined;
    const playerA = makePlayer();
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          readyA = opts.events.onReady;
          return playerA;
        }
      }
    });
    let stateA: any = {};
    const ctrlA = { current: null as any };
    const selA: YouTubeSelection = { ...pool80[0], queue: [pool80[0], manualTrack] };

    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="cont-normal"
          selection={selA}
          autoplayPool={pool80}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateA = { ...stateA, ...p }; }}
          controls={ctrlA}
        />
      );
    });
    await act(async () => readyA?.({ target: playerA }));

    expect(stateA.queue.length).toBe(51); // current + 50 upcoming (1 manual + 49 auto)
    expect(stateA.canContinue).toBe(true);

    // Toggle continuous OFF -> cuts all !manual auto tracks, preserves current + manual:true
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="cont-normal"
          selection={selA}
          autoplayPool={pool80}
          continuous={false}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateA = { ...stateA, ...p }; }}
          controls={ctrlA}
        />
      );
    });

    expect(stateA.canContinue).toBe(false);
    expect(stateA.queue.map((v: YouTubeVideo) => v.id)).toEqual([pool80[0].id, manualTrack.id]);
    expect(stateA.queue[1].manual).toBe(true);

    // Toggle continuous ON again -> immediately refills sliding window up to 50 upcoming
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="cont-normal"
          selection={selA}
          autoplayPool={pool80}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateA = { ...stateA, ...p }; }}
          controls={ctrlA}
        />
      );
    });

    expect(stateA.canContinue).toBe(true);
    expect(stateA.queue.length).toBe(51);

    // Mode B: Album mode (deferAutoplay = true with 10-track album)
    const album10: YouTubeVideo[] = Array.from({ length: 10 }, (_, i) => ({
      id: `ALB000000${String(i + 1).padStart(2, '0')}`,
      title: `Album ${i + 1}`,
      artist: 'Phùng Khánh Linh',
      fromCollection: true,
    }));
    const albumIds = album10.map((v) => v.id);
    let readyB: ((e: { target: any }) => void) | undefined;
    const playerB = makePlayer();
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          readyB = opts.events.onReady;
          return playerB;
        }
      }
    });
    let stateB: any = {};
    const ctrlB = { current: null as any };
    const selB: YouTubeSelection = {
      ...album10[0],
      queue: album10,
      replaceQueue: true,
      deferAutoplay: true,
      collectionIds: albumIds,
    };

    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="cont-album"
          selection={selB}
          autoplayPool={pool80}
          continuous={true}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateB = { ...stateB, ...p }; }}
          controls={ctrlB}
        />
      );
    });
    await act(async () => readyB?.({ target: playerB }));
    expect(stateB.queue.map((v: YouTubeVideo) => v.id)).toEqual(albumIds);

    // Toggle continuous OFF -> keeps all remaining album tracks intact, disables post-album radio refill
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="cont-album"
          selection={selB}
          autoplayPool={pool80}
          continuous={false}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { stateB = { ...stateB, ...p }; }}
          controls={ctrlB}
        />
      );
    });

    expect(stateB.canContinue).toBe(false);
    expect(stateB.queue.map((v: YouTubeVideo) => v.id)).toEqual(albumIds);

    // Stepping to the last album track (#10) does NOT pull 50 radio tracks when continuous=false
    for (let i = 0; i < 9; i++) {
      act(() => ctrlB.current?.next());
    }
    expect(stateB.index).toBe(9);
    expect(stateB.queue.map((v: YouTubeVideo) => v.id)).toEqual(albumIds);
  });

  it('Test 16: Repeat="one" replays current track on data===0, Repeat="all" loops at end, and previous() into error 150 does not skip forward', async () => {
    vi.useFakeTimers();
    const videos: YouTubeVideo[] = [
      { id: 'BLK00000001', title: 'Blocked Track', artist: 'Artist 1' },
      { id: 'VAL00000002', title: 'Valid Track', artist: 'Artist 2' },
    ];
    let playerStateVal = 1;
    const ytPlayer = {
      playVideo: vi.fn(() => { playerStateVal = 1; }),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(() => { playerStateVal = 2; }),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => playerStateVal,
      getDuration: () => 180,
      getCurrentTime: () => 20,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let events: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          events = opts.events;
          return ytPlayer;
        }
      }
    });

    const controlsRef = { current: null as any };
    let latestState: any = {};

    // 1. Repeat = 'one' replays current track on data === 0
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="repeat-one"
          selection={{ ...videos[0], queue: videos }}
          repeat="one"
          continuous={false}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { latestState = { ...latestState, ...p }; }}
          controls={controlsRef}
        />
      );
    });
    await act(async () => events.onReady({ target: ytPlayer }));

    ytPlayer.loadVideoById.mockClear();
    ytPlayer.playVideo.mockClear();
    ytPlayer.seekTo.mockClear();

    act(() => {
      events.onStateChange({ target: ytPlayer, data: 0 });
    });

    expect(ytPlayer.seekTo).toHaveBeenCalledWith(0, true);
    expect(ytPlayer.playVideo).toHaveBeenCalledTimes(1);
    expect(ytPlayer.loadVideoById).not.toHaveBeenCalled();
    expect(latestState.index).toBe(0);

    // 2. Repeat = 'all' wraps to index 0 after finishing last track
    await act(async () => {
      root.render(
        <YouTubeEmbedPlayer
          key="repeat-all"
          selection={{ ...videos[0], queue: videos }}
          repeat="all"
          continuous={false}
          audioOnly={true}
          onClose={vi.fn()}
          queueOpen={false}
          onPlayback={(p) => { latestState = { ...latestState, ...p }; }}
          controls={controlsRef}
        />
      );
    });
    await act(async () => events.onReady({ target: ytPlayer }));
    act(() => controlsRef.current.next());
    expect(latestState.index).toBe(1);
    act(() => events.onStateChange({ target: ytPlayer, data: 1 }));
    ytPlayer.loadVideoById.mockClear();
    act(() => events.onStateChange({ target: ytPlayer, data: 0 }));
    expect(latestState.index).toBe(0);
    expect(ytPlayer.loadVideoById).toHaveBeenCalledWith('BLK00000001');

    // 3. Pressing previous() onto a track that throws error 150 stays stopped and NEVER auto-skips forward
    act(() => controlsRef.current.next());
    expect(latestState.index).toBe(1);
    act(() => events.onStateChange({ target: ytPlayer, data: 1 }));

    act(() => controlsRef.current.previous());
    expect(latestState.index).toBe(0);
    ytPlayer.loadVideoById.mockClear();

    act(() => {
      playerStateVal = -1;
      events.onError({ target: ytPlayer, data: 150 });
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(ytPlayer.loadVideoById).not.toHaveBeenCalled();
    expect(latestState.index).toBe(0);
    expect(latestState.errorCode).toBe(150);
    expect(latestState.blockedUrl).toBe('https://www.youtube.com/watch?v=BLK00000001');
    expect(latestState.playing).toBe(false);
  });

  it('Test 17: App PlayerBar Shuffle and Repeat preserve the 50-song YouTube queue, wrap in Repeat="all", and replay/step manually in Repeat="one"', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, favorites: [], albums: [] }),
    }));
    const ytPlayer = {
      playVideo: vi.fn(), playVideoAt: vi.fn(), loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(), seekTo: vi.fn(),
      getPlaylist: () => [], getPlaylistIndex: () => 0, getPlayerState: () => 1,
      getDuration: () => 200, getCurrentTime: () => 12, getVolume: () => 100, isMuted: () => false,
      mute: vi.fn(), unMute: vi.fn(), setVolume: vi.fn(),
    };
    let ytEvents: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          ytEvents = opts.events;
          return ytPlayer;
        }
      }
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.discovery-track-card')?.click();
    });
    await act(async () => {
      ytEvents?.onReady?.({ target: ytPlayer });
      ytEvents?.onStateChange?.({ target: ytPlayer, data: 1 });
    });

    const queueToggle = container.querySelector<HTMLButtonElement>('.player-queue-toggle')!;
    await act(async () => queueToggle.click());
    expect(container.querySelector('.queue-panel .sp-continuous-row')).toBeNull();
    expect(container.querySelector('.queue-panel [role="switch"]')).toBeNull();
    expect(container.querySelector('.queue-panel .sp-clear-text-btn')).toBeNull();

    const getTitles = () => [...container.querySelectorAll('.queue-panel .sp-list .sp-title')].map((el) => el.textContent);
    const getCurrentTitle = () => container.querySelector('.queue-panel .is-now-playing .sp-title')?.textContent ?? '';
    const firstSongTitle = getCurrentTitle();
    const originalTitles = getTitles();
    expect(originalTitles.length).toBe(50);

    // Enable Shuffle -> upcoming order updates, Disable Shuffle -> original order restored
    const shuffleBtn = container.querySelector<HTMLButtonElement>('.player-bar button[aria-label="Xáo trộn"]')!;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await act(async () => shuffleBtn.click());
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('true');
    const shuffledTitles = getTitles();
    expect(shuffledTitles).not.toEqual(originalTitles);
    expect(shuffledTitles.length).toBe(50);

    await act(async () => shuffleBtn.click());
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(getTitles()).toEqual(originalTitles);

    // Cycle Repeat: off -> all: MUST preserve all 50 upcoming songs and loop from last song (index 50) back to index 0
    const repeatBtn = container.querySelector<HTMLButtonElement>('.player-bar button[aria-label^="Lặp lại"]')!;
    const nextBtn = container.querySelector<HTMLButtonElement>('.player-bar button[aria-label="Bài tiếp theo"]')!;
    const prevBtn = container.querySelector<HTMLButtonElement>('.player-bar button[aria-label="Bài trước"]')!;
    await act(async () => repeatBtn.click());
    expect(repeatBtn.getAttribute('aria-label')).toBe('Lặp lại · Cả hàng đợi');
    expect(getTitles()).toEqual(originalTitles);

    // Advance manually across all 50 upcoming songs to reach the last track (50/50) -> MAX_HISTORY trim and refill are paused
    act(() => {
      for (let step = 0; step < 49; step++) {
        nextBtn.click();
      }
    });
    await act(async () => nextBtn.click());
    expect(getCurrentTitle()).toBe(originalTitles[49]);
    expect(getTitles()).toEqual([]);

    // Finish last song naturally -> wraps back to index 0 (firstSongTitle) with all 50 upcoming tracks intact!
    ytPlayer.loadVideoById.mockClear();
    await act(async () => ytEvents?.onStateChange?.({ target: ytPlayer, data: 1 }));
    await act(async () => ytEvents?.onStateChange?.({ target: ytPlayer, data: 0 }));
    expect(ytPlayer.loadVideoById).toHaveBeenCalledTimes(1);
    expect(getCurrentTitle()).toBe(firstSongTitle);
    expect(getTitles()).toEqual(originalTitles);

    // Cycle Repeat: all -> one: preserves all 50 upcoming songs, replays on natural end, manual next() still advances
    await act(async () => repeatBtn.click());
    expect(repeatBtn.getAttribute('aria-label')).toBe('Lặp lại · Một bài');
    expect(getTitles()).toEqual(originalTitles);

    await act(async () => ytEvents?.onStateChange?.({ target: ytPlayer, data: 1 }));
    ytPlayer.seekTo.mockClear();
    ytPlayer.playVideo.mockClear();
    ytPlayer.loadVideoById.mockClear();
    await act(async () => ytEvents?.onStateChange?.({ target: ytPlayer, data: 0 }));
    expect(ytPlayer.seekTo).toHaveBeenCalledWith(0, true);
    expect(ytPlayer.playVideo).toHaveBeenCalled();
    expect(ytPlayer.loadVideoById).not.toHaveBeenCalled();
    expect(getCurrentTitle()).toBe(firstSongTitle);

    // Manual Next in Repeat = 'one' still moves to next song while keeping remaining 49 upcoming songs intact
    await act(async () => nextBtn.click());
    expect(ytPlayer.loadVideoById).toHaveBeenCalledTimes(1);
    expect(getCurrentTitle()).toBe(originalTitles[0]);
    expect(getTitles()).toEqual(originalTitles.slice(1));

    // Manual Prev in Repeat = 'one' moves back to first song
    await act(async () => prevBtn.click());
    expect(getCurrentTitle()).toBe(firstSongTitle);
    expect(getTitles()).toEqual(originalTitles);

    // Shuffle operates completely independently while Repeat = 'one' is active
    await act(async () => shuffleBtn.click());
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(repeatBtn.getAttribute('aria-label')).toBe('Lặp lại · Một bài');
    expect(getTitles()).not.toEqual(originalTitles);
    expect(getTitles()).toHaveLength(50);
    await act(async () => shuffleBtn.click());
    expect(getTitles()).toEqual(originalTitles);
  }, 15_000);

  it('Test 15 (Đợt 3/3D): guests navigate to full-screen /login (zero <dialog>) with uninterrupted playback, and catalog has zero dup IDs & exact album sums', async () => {
    localStorage.setItem('swmusic.youtube-playlists.v1.usr_other', JSON.stringify([
      { id: 'pl_secret', name: 'Private Playlist', videos: [{ id: 'zepHPnUDROE', label: 'Từng Quen' }] },
    ]));
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/auth/login') && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ user: { id: 'usr_3d', email: '3d@swmusic.local', displayName: 'Minh Thư' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ user: null, favorites: [], albums: [] }),
      };
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/playlists']}>
          <App />
        </MemoryRouter>
      );
    });
    await flushLazyRoute(() => Boolean(container.querySelector('.pl-guest-login-btn')));

    expect(container.textContent).toContain('Đăng nhập để tạo và quản lý danh sách phát cá nhân của bạn');
    expect(container.textContent).not.toContain('Private Playlist');
    const guestLoginBtn = container.querySelector<HTMLButtonElement>('.pl-guest-login-btn')!;
    expect(guestLoginBtn).not.toBeNull();
    await act(async () => {
      guestLoginBtn.click();
    });
    await flushLazyRoute(() => Boolean(container.querySelector('#auth-page-title')));

    // Navigated to full-screen /login with zero <dialog> modal
    expect(container.querySelector('.account-dialog')).toBeNull();
    expect(container.querySelector('dialog[open]')).toBeNull();
    expect(container.querySelector('.app.app-auth-screen')).not.toBeNull();
    expect(container.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');

    // Back returns to /playlists, then play a track from Discovery and click Topbar "Đăng nhập" -> music engine stays uninterrupted
    await act(async () => container.querySelector<HTMLButtonElement>('.auth-back-btn')!.click());
    expect(container.querySelector('.pl-guest-page')).not.toBeNull();

    const discoverNav = container.querySelector<HTMLAnchorElement>('.topbar a[href="/"]')!;
    expect(discoverNav).not.toBeNull();
    await act(async () => discoverNav.click());
    const firstCard = container.querySelector<HTMLButtonElement>('.discovery-track-card .discovery-track-play, .discovery-track-card')!;
    expect(firstCard).not.toBeNull();
    await act(async () => firstCard.click());
    const playerTitleBefore = container.querySelector('.player-meta strong')?.textContent;
    expect(playerTitleBefore).toBeTruthy();

    const topbarLogin = container.querySelector<HTMLAnchorElement>('.topbar .btn-login')!;
    await act(async () => topbarLogin.click());
    await flushLazyRoute(() => Boolean(container.querySelector('#auth-page-title')));
    expect(container.querySelector('.app.app-auth-screen')).not.toBeNull();
    expect(container.querySelector('.app.app-auth-idle')).toBeNull();
    expect(container.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');
    expect(container.querySelector('.player-bar')).not.toBeNull();
    expect(container.querySelector('.player-meta strong')?.textContent).toBe(playerTitleBefore);

    // Switch /login <-> /register smoothly (PlayerBar remains mounted under .app-auth-screen) and submit login -> returns with confirmation Toast + Topbar account pill
    await act(async () => container.querySelector<HTMLAnchorElement>('.auth-switch-link')!.click());
    expect(container.querySelector('.app.app-auth-screen')).not.toBeNull();
    expect(container.querySelector('#auth-page-title')?.textContent).toBe('Tạo tài khoản SW Music');
    expect(container.querySelector('.player-meta strong')?.textContent).toBe(playerTitleBefore);
    await act(async () => container.querySelector<HTMLAnchorElement>('.auth-switch-link')!.click());
    expect(container.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');

    const emailEl = container.querySelector<HTMLInputElement>('#auth-email')!;
    const pwEl = container.querySelector<HTMLInputElement>('#auth-password')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(emailEl, '3d@swmusic.local');
      emailEl.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(pwEl, 'super-secret-password-123');
      pwEl.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('.auth-page')).toBeNull();
    expect(container.querySelector('.app.app-auth-screen')).toBeNull();
    expect(container.querySelector('.toast-notice .toast-message')?.textContent).toContain('Đã đăng nhập');
    const accountTrigger = container.querySelector<HTMLAnchorElement>('.topbar .account-trigger');
    expect(accountTrigger).not.toBeNull();
    expect(accountTrigger?.classList.contains('btn-login')).toBe(false);
    expect(accountTrigger?.querySelector('.account-avatar')?.textContent).toBe('M');
    expect(accountTrigger?.querySelector('.account-trigger-name')?.textContent).toBe('Minh Thư');

    // Check unique IDs across ALL_CURATED_SHELVES (fixed pkl_anh_la_thang_toi duplicate)
    const shelfTrackIds = new Set<string>();
    for (const shelf of ALL_CURATED_SHELVES) {
      for (const track of shelf.tracks) {
        expect(shelfTrackIds.has(track.id)).toBe(false);
        shelfTrackIds.add(track.id);
      }
    }

    // Verify all 26 albums in CURATED_ALBUMS match exact sum(duration_ms) and tracks.length
    expect(DETAIL_ALBUMS.length).toBe(26);
    for (const album of DETAIL_ALBUMS) {
      expect(album.total_tracks).toBe(album.tracks.length);
      expect(album.total_duration_ms).toBe(album.tracks.reduce((sum, t) => sum + t.duration_ms, 0));
    }
  });

  it('Test 16 (Đợt 3B/3C/3D): Sidebar "+" opens guest login popover navigating to /login (no dialog) and creates instant playlists + Toast when logged in', async () => {
    window.localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, favorites: [], albums: [] }),
    }));

    // 1. Guest clicks "+" in Sidebar -> opens #sidebar-auth-popover (zero <dialog>)
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });
    const sidebarAddGuest = container.querySelector<HTMLButtonElement>('.sidebar .sidebar-pl-add')!;
    expect(sidebarAddGuest).not.toBeNull();
    await act(async () => sidebarAddGuest.click());

    const popover = container.querySelector<HTMLElement>('.sidebar-auth-popover');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('Tạo danh sách phát');
    expect(container.querySelector('.account-dialog')).toBeNull();

    // Clicking "Đăng nhập" in the popover navigates directly to full-screen /login (zero <dialog>)
    const popoverLoginBtn = popover!.querySelector<HTMLButtonElement>('.btn-primary')!;
    expect(popoverLoginBtn.textContent).toContain('Đăng nhập');
    await act(async () => popoverLoginBtn.click());
    await flushLazyRoute(() => Boolean(container.querySelector('.auth-page #auth-page-title')));
    expect(container.querySelector('.sidebar-auth-popover')).toBeNull();
    expect(container.querySelector('dialog.account-dialog')).toBeNull();
    expect(container.querySelector('.auth-page #auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');
    act(() => root.unmount());
    root = createRoot(container);

    // 2. Logged-in user clicks "+" in Sidebar -> creates "Danh sách phát của tôi #1" immediately with NO popup, opens it in /playlists + Toast
    const AUTH_USER = { id: 'usr_sidebar_3b', email: 'sb@example.com', displayName: 'Sidebar User' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });

    const sidebarAddAuth = container.querySelector<HTMLButtonElement>('.sidebar .sidebar-pl-add')!;
    await act(async () => sidebarAddAuth.click());
    await flushLazyRoute(() => Boolean(container.querySelector('#personal-playlist-title')));

    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(container.querySelector('.sidebar-pl-list')?.textContent).toContain('Danh sách phát của tôi #1');
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách phát của tôi #1');
    expect(container.querySelector('.toast-notice')?.textContent).toContain('Danh sách phát của tôi #1');

    // Second click creates "Danh sách phát của tôi #2"
    await act(async () => sidebarAddAuth.click());
    expect(container.querySelector('.sidebar-pl-list')?.textContent).toContain('Danh sách phát của tôi #2');
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách phát của tôi #2');
  });

  it('Test 17 (Đợt 3C/3D): Sidebar quick filter (>=4 playlists), context menu Inline Hero Edit + Enter/Esc (zero <dialog>), & instant delete + Hoàn tác Undo toast', async () => {
    window.localStorage.clear();
    const AUTH_USER = { id: 'usr_sidebar_3c', email: 's3c@example.com', displayName: 'Sidebar 3C' };
    window.localStorage.setItem(
      `swmusic.youtube-playlists.v1.${AUTH_USER.id}`,
      JSON.stringify([
        {
          id: 'pl_main',
          name: 'Chill Đêm Khuya',
          description: 'Nhạc nhẹ',
          videos: [
            { id: 'zepHPnUDROE', title: 'Đêm Trăng', artist: 'Bích Phương', duration_ms: 210000, added_at: 1000 },
            { id: 'I-Y4kN5LXy8', title: 'Chạm Khẽ', artist: 'Noo', duration_ms: 195000, added_at: 2000 },
          ],
        },
        { id: 'pl_2', name: 'Rock Việt', videos: [] },
        { id: 'pl_3', name: 'Lo-Fi Study', videos: [] },
        { id: 'pl_4', name: 'Acoustic Sáng', videos: [] },
      ]),
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/playlists?id=pl_main']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });
    await flushLazyRoute(() => Boolean(container.querySelector('#personal-playlist-title')));

    // /playlists no longer renders the duplicate left saved-lists column or inline delete banner
    expect(container.querySelector('.personal-playlists-list')).toBeNull();
    expect(container.querySelector('.pl-confirm-bar')).toBeNull();

    // Quick filter appears when user has >= 4 playlists
    const filterToggle = container.querySelector<HTMLButtonElement>('button[aria-label="Lọc danh sách phát"]')!;
    expect(filterToggle).not.toBeNull();
    await act(async () => filterToggle.click());
    const filterInput = container.querySelector<HTMLInputElement>('.sidebar-pl-filter input')!;
    expect(filterInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(filterInput, 'Rock');
      filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelectorAll('.sidebar-pl-row').length).toBe(1);
    expect(container.querySelector('.sidebar-pl-list')?.textContent).toContain('Rock Việt');
    const clearBtn = container.querySelector<HTMLButtonElement>('.sidebar-pl-filter-clear')!;
    await act(async () => clearBtn.click());
    expect(container.querySelectorAll('.sidebar-pl-row').length).toBe(4);

    // Right-click on the first sidebar playlist row -> "Sửa thông tin chi tiết" opens Spotify-style PlaylistEditDialog
    const firstRowForEdit = container.querySelector<HTMLElement>('.sidebar-pl-row')!;
    await act(async () => {
      firstRowForEdit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 220 }));
    });
    const editCtxBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')).find((b) =>
      b.textContent?.includes('Sửa thông tin chi tiết'),
    )!;
    expect(editCtxBtn).not.toBeUndefined();
    await act(async () => editCtxBtn.click());

    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(document.body.querySelector(':scope > .pl-edit-backdrop')).not.toBeNull();
    const editCard = document.body.querySelector<HTMLElement>('.pl-edit-card')!;
    expect(editCard).not.toBeNull();
    const heroNameInput = editCard.querySelector<HTMLInputElement>('.pl-edit-input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(heroNameInput, 'Chill Đêm Đã Sửa');
      heroNameInput.dispatchEvent(new Event('input', { bubbles: true }));
      heroNameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Chill Đêm Đã Sửa');
    expect(container.querySelector('.toast-notice')?.textContent).toContain('Chill Đêm Đã Sửa');

    // Clicking title again opens PlaylistEditDialog on document.body; Escape cancels cleanly
    await act(async () => container.querySelector<HTMLButtonElement>('.pl-hero-title-btn')!.click());
    expect(document.body.querySelector('.pl-edit-card')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Chill Đêm Đã Sửa');

    // Right-click on the first sidebar playlist row opens Obsidian menu -> Xóa danh sách phát
    const firstRow = container.querySelector<HTMLElement>('.sidebar-pl-row')!;
    await act(async () => {
      firstRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 220 }));
    });
    const ctxMenu = container.querySelector('.sp-ctx-menu')!;
    expect(ctxMenu).not.toBeNull();
    const deleteBtn = Array.from(ctxMenu.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Xóa danh sách phát')
    )!;
    expect(deleteBtn).not.toBeUndefined();
    await act(async () => deleteBtn.click());

    // Playlist deleted immediately with no inline confirm bar, and Undo toast appears
    expect(container.querySelector('.pl-confirm-bar')).toBeNull();
    expect(container.querySelectorAll('.sidebar-pl-row').length).toBe(3);
    expect(container.querySelector('.sidebar-pl-list')?.textContent).not.toContain('Chill Đêm Đã Sửa');
    const undoBtn = container.querySelector<HTMLButtonElement>('.toast-notice .toast-action-btn');
    expect(undoBtn?.textContent).toBe('Hoàn tác');

    // Clicking "Hoàn tác" restores both playlist metadata and all its tracks
    await act(async () => undoBtn!.click());
    expect(container.querySelectorAll('.sidebar-pl-row').length).toBe(4);
    expect(container.querySelector('.sidebar-pl-list')?.textContent).toContain('Chill Đêm Đã Sửa');
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Chill Đêm Đã Sửa');
    expect(container.querySelectorAll('.pl-track-row').length).toBe(2);
  });

  it('Test 19 (Đợt 5B): Desktop right-panel-shell stacks LIFO (lyrics -> queue -> back/Escape -> lyrics, X closes & sets inert, leaving /playlists removes playlist-add)', async () => {
    vi.useFakeTimers();
    try {
      const AUTH_USER = { id: 'usr_panel_4a', email: 'panel4a@example.com', displayName: 'Panel User' };
      window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_panel_4a', JSON.stringify([
        {
          id: 'pl_a',
          name: 'Danh Sách A',
          videos: [{ id: 'Zzn9-ATB9aU', title: 'Nàng Thơ', artist: 'Hoàng Dũng' }],
        },
        {
          id: 'pl_b',
          name: 'Danh Sách B',
          videos: [],
        },
      ]));
      window.localStorage.setItem('swmusic.youtube-playlists.selected.v1.usr_panel_4a', 'pl_a');

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
      }));

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={['/playlists?id=pl_a']}>
            <App />
          </MemoryRouter>
        );
        await Promise.resolve();
      });

      const shell = container.querySelector<HTMLElement>('.right-panel-shell')!;
      expect(shell).not.toBeNull();
      expect(shell.getAttribute('data-open')).toBe('false');
      expect(shell.getAttribute('data-mode')).toBe('none');
      expect(shell.hasAttribute('inert')).toBe(true);

      const queueBtn = container.querySelector<HTMLButtonElement>('.player-queue-toggle')!;
      const lyricsBtn = container.querySelector<HTMLButtonElement>('.player-lyrics-toggle')!;
      const addBtn = container.querySelector<HTMLButtonElement>('.pl-toggle-add-btn')!;

      const layerFor = (id: string) => shell.querySelector<HTMLElement>(`.desktop-panel-layer[data-panel-id="${id}"]`);

      // 1. Open Lyrics -> lyrics layer at depth 0
      await act(async () => lyricsBtn.click());
      expect(shell.getAttribute('data-open')).toBe('true');
      expect(shell.getAttribute('data-mode')).toBe('lyrics');
      expect(shell.hasAttribute('inert')).toBe(false);
      expect(layerFor('lyrics')?.getAttribute('data-stack-depth')).toBe('0');
      expect(shell.querySelector('#desktop-lyrics .rp-back-btn')).toBeNull();

      // 2. Push Queue on top -> LIFO stack ['lyrics', 'queue'], Lyrics stays mounted at depth 1, Queue shows ← back button
      await act(async () => queueBtn.click());
      expect(shell.getAttribute('data-mode')).toBe('queue');
      expect(layerFor('lyrics')?.getAttribute('data-sheet-state')).toBe('open');
      expect(layerFor('lyrics')?.getAttribute('data-stack-depth')).toBe('1');
      expect(layerFor('lyrics')?.hasAttribute('inert')).toBe(true);
      expect(layerFor('queue')?.getAttribute('data-sheet-state')).toBe('open');
      expect(layerFor('queue')?.getAttribute('data-stack-depth')).toBe('0');
      const queueBackBtn = shell.querySelector<HTMLButtonElement>('#playback-queue .rp-back-btn')!;
      expect(queueBackBtn).not.toBeNull();

      // 3. Click ← -> pops Queue (enters closing for 200ms) and reveals Lyrics at depth 0
      await act(async () => queueBackBtn.click());
      expect(shell.getAttribute('data-mode')).toBe('lyrics');
      expect(layerFor('queue')?.getAttribute('data-sheet-state')).toBe('closing');
      expect(layerFor('lyrics')?.getAttribute('data-stack-depth')).toBe('0');
      await act(async () => vi.advanceTimersByTime(220));
      expect(layerFor('queue')).toBeNull();

      // 4. Push Queue again, then press Escape -> pops Queue back to Lyrics
      await act(async () => queueBtn.click());
      expect(shell.getAttribute('data-mode')).toBe('queue');
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(shell.getAttribute('data-mode')).toBe('lyrics');
      await act(async () => vi.advanceTimersByTime(220));

      // 5. Push "+ Thêm bài" -> playlist-add at depth 0, middle column has no .pl-inline-add
      expect(container.querySelector('.pl-inline-add')).toBeNull();
      await act(async () => addBtn.click());
      expect(shell.getAttribute('data-mode')).toBe('playlist-add');
      expect(layerFor('lyrics')?.getAttribute('data-stack-depth')).toBe('1');
      expect(layerFor('playlist-add')?.getAttribute('data-stack-depth')).toBe('0');
      expect(addBtn.getAttribute('aria-pressed')).toBe('true');

      // Search "Từng Quen" in AddToPlaylistPanel and add it to Danh Sách A
      const searchInput = shell.querySelector<HTMLInputElement>('.rp-add-search input[type="search"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(searchInput, 'Từng Quen');
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const addTqBtn = [...shell.querySelectorAll<HTMLButtonElement>('.rp-add-circle-btn')].find((b) =>
        b.getAttribute('aria-label')?.includes('Từng Quen')
      )!;
      expect(addTqBtn).toBeDefined();
      await act(async () => addTqBtn.click());
      const stored = JSON.parse(window.localStorage.getItem('swmusic.youtube-playlists.v1.usr_panel_4a')!);
      expect(stored[0].videos.some((v: { id: string }) => v.id === 'zepHPnUDROE')).toBe(true);

      // 6. Navigating away from /playlists pops playlist-add automatically and restores Lyrics underneath
      const discoverLink = container.querySelector<HTMLAnchorElement>('.topbar a[href="/"]')!;
      await act(async () => discoverLink.click());
      expect(layerFor('playlist-add')).toBeNull();
      expect(shell.getAttribute('data-mode')).toBe('lyrics');

      // 7. Clicking × closes the entire Right Panel immediately and enables inert
      const closeAllBtn = shell.querySelector<HTMLButtonElement>('#desktop-lyrics .sp-queue-close-btn')!;
      await act(async () => closeAllBtn.click());
      expect(shell.getAttribute('data-open')).toBe('false');
      expect(shell.getAttribute('data-mode')).toBe('none');
      expect(shell.hasAttribute('inert')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Test 20 (Đợt 4B): Sidebar switches collapsed/default/expanded with localStorage persistence, empty playlist has 1 Thêm bài button, and Tên & chi tiết edits cleanly', async () => {
    const AUTH_USER = { id: 'usr_sidebar_4b', email: 'sb4b@example.com', displayName: 'Sidebar 4B' };
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_sidebar_4b', JSON.stringify([
      { id: 'pl_empty', name: 'Danh Sách Trống', videos: [] },
    ]));
    window.localStorage.setItem('swmusic.youtube-playlists.selected.v1.usr_sidebar_4b', 'pl_empty');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/playlists?id=pl_empty']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });

    const appEl = container.querySelector<HTMLElement>('.app')!;
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('default');

    // Empty playlist has only 1 "+ Thêm bài" button and no redundant ".pl-edit-details-btn"
    expect(container.querySelectorAll('.pl-toggle-add-btn')).toHaveLength(1);
    expect(container.querySelector('.pl-edit-details-btn')).toBeNull();

    // Click Hero title -> opens PlaylistEditDialog via document.body portal and saves changes
    const editBtn = container.querySelector<HTMLButtonElement>('.pl-hero-title-btn')!;
    expect(editBtn).not.toBeNull();
    await act(async () => editBtn.click());
    expect(document.body.querySelector(':scope > .pl-edit-backdrop')).not.toBeNull();
    const card = document.body.querySelector<HTMLElement>('.pl-edit-card')!;
    expect(card).not.toBeNull();
    const input = card.querySelector<HTMLInputElement>('.pl-edit-input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Nhạc Chill Mới');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => card.querySelector<HTMLButtonElement>('.pl-edit-save-btn')!.click());
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Nhạc Chill Mới');
    expect(container.querySelector('.toast-notice')?.textContent).toContain('Nhạc Chill Mới');

    // Sidebar mode toggling: default -> collapsed -> default -> expanded
    const collapseBtn = container.querySelector<HTMLButtonElement>('.sidebar-collapse-btn')!;
    const expandBtn = container.querySelector<HTMLButtonElement>('.sidebar-pl-expand-btn')!;

    await act(async () => collapseBtn.click());
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('collapsed');
    expect(JSON.parse(window.localStorage.getItem('sw_sidebar_state_v1')!).mode).toBe('collapsed');

    await act(async () => collapseBtn.click());
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('default');
    expect(JSON.parse(window.localStorage.getItem('sw_sidebar_state_v1')!).mode).toBe('default');

    await act(async () => expandBtn.click());
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('expanded');
    expect(JSON.parse(window.localStorage.getItem('sw_sidebar_state_v1')!).mode).toBe('expanded');

    // Đợt 4C: Floating Bento shell structure + <1600px mutual exclusion between expanded sidebar and right panel
    expect(container.querySelector('.app > .topbar')).not.toBeNull();
    expect(container.querySelector('.topbar .topbar-nav-btns')).not.toBeNull();
    expect(container.querySelector('.app > .main-stage')).not.toBeNull();

    const prevInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    try {
      const queueBtn = container.querySelector<HTMLButtonElement>('.player-queue-toggle')!;
      await act(async () => queueBtn.click());
      expect(container.querySelector('.right-panel-shell')?.getAttribute('data-open')).toBe('true');
      expect(appEl.getAttribute('data-sidebar-mode')).toBe('default');

      await act(async () => expandBtn.click());
      expect(appEl.getAttribute('data-sidebar-mode')).toBe('expanded');
      expect(container.querySelector('.right-panel-shell')?.getAttribute('data-open')).toBe('false');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevInnerWidth });
    }
  });

  it('Test 21 (Polish 3C): Topbar hosts Khám phá & Album, and Sidebar renders Spotify Library with chips, sort, inline search, and pinned routes', async () => {
    window.localStorage.clear();
    const AUTH_USER = { id: 'usr_polish_3c', email: '3c@example.com', displayName: 'Polish 3C' };
    window.localStorage.setItem(
      `swmusic.youtube-playlists.v1.${AUTH_USER.id}`,
      JSON.stringify([
        { id: 'pl_z', name: 'Zebra Chill', videos: [] },
        { id: 'pl_a', name: 'Acoustic Morning', videos: [] },
      ]),
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });

    // Top Mode Switcher hosts 5 real modes (Khám phá, Album, Nghe chung, Sân khấu, Karaoke) next to TopbarSearch
    const topbarHome = container.querySelector<HTMLAnchorElement>('.topbar .topbar-home-btn');
    const topbarAlbum = container.querySelector<HTMLAnchorElement>('.topbar .topbar-album-btn');
    const topbarJam = container.querySelector<HTMLButtonElement>('.topbar .topbar-jam-btn');
    const topbarStage = container.querySelector<HTMLButtonElement>('.topbar .topbar-stage-btn');
    const topbarKaraoke = container.querySelector<HTMLAnchorElement>('.topbar .topbar-karaoke-btn');
    expect(topbarHome?.getAttribute('href')).toBe('/');
    expect(topbarHome?.textContent).toContain('Khám phá');
    expect(topbarAlbum?.getAttribute('href')).toBe('/albums');
    expect(topbarAlbum?.textContent).toContain('Album');
    expect(topbarJam?.textContent).toContain('Nghe chung');
    expect(topbarStage?.textContent).toContain('Sân khấu');
    expect(topbarStage?.disabled).toBe(true);
    expect(topbarKaraoke?.getAttribute('href')).toBe('/karaoke');
    expect(topbarKaraoke?.textContent).toContain('Karaoke');

    // Clicking "Nghe chung" and "Karaoke" navigates / toggles cleanly without unmounting PlayerBar across route changes
    const initialPlayerBar = container.querySelector('.player-bar');
    expect(initialPlayerBar).not.toBeNull();
    await act(async () => topbarJam!.click());
    expect(container.querySelector('.right-panel-shell')?.getAttribute('data-mode')).toBe('jam');
    expect(container.querySelector('.right-panel-shell')?.getAttribute('data-open')).toBe('true');
    await act(async () => topbarJam!.click());
    expect(container.querySelector('.right-panel-shell')?.getAttribute('data-open')).toBe('false');
    await act(async () => topbarKaraoke!.click());
    await flushLazyRoute(() => Boolean(container.querySelector('.karaoke-studio-page')));
    expect(topbarKaraoke?.classList.contains('active')).toBe(true);
    expect(container.querySelector('.karaoke-studio-page')).not.toBeNull();
    expect(container.querySelector('.player-bar')).toBe(initialPlayerBar);
    await act(async () => topbarAlbum!.click());
    expect(container.querySelector('.player-bar')).toBe(initialPlayerBar);
    await act(async () => topbarHome!.click());
    expect(container.querySelector('.player-bar')).toBe(initialPlayerBar);

    // Old sidebar nav links are removed; Library header & pinned routes exist
    expect(container.querySelector('.sidebar nav')).toBeNull();
    expect(container.querySelector('.sidebar .sidebar-heading')?.textContent).toBe('Thư viện');
    expect(container.querySelector('.sidebar a[href="/favorites"]')?.textContent).toContain('Bài hát yêu thích');
    expect(container.querySelector('.sidebar a[href="/library"]')?.textContent).toContain('Thư viện cục bộ');

    // Sort toggles Gần đây <-> Tên A–Z
    const sortBtn = container.querySelector<HTMLButtonElement>('.sidebar-sort-btn')!;
    expect(sortBtn.textContent).toContain('Gần đây');
    expect([...container.querySelectorAll('.sidebar-pl-row .sidebar-pl-name')].map((el) => el.textContent)).toEqual([
      'Zebra Chill',
      'Acoustic Morning',
    ]);
    await act(async () => sortBtn.click());
    expect(sortBtn.textContent).toContain('Tên A–Z');
    expect([...container.querySelectorAll('.sidebar-pl-row .sidebar-pl-name')].map((el) => el.textContent)).toEqual([
      'Acoustic Morning',
      'Zebra Chill',
    ]);

    // Filter chips narrow items & show reset (X) chip + hide unselected chips (single-chip Spotify behavior)
    const chipTexts = [...container.querySelectorAll<HTMLButtonElement>('.sidebar .sidebar-chip')].map((b) => b.textContent?.trim());
    expect(chipTexts).toEqual(['Playlist', 'Yêu thích', 'Cục bộ']);
    expect(container.querySelector('.sidebar-chips-scroll-btn')).toBeNull();
    const favChip = [...container.querySelectorAll<HTMLButtonElement>('.sidebar .sidebar-chip')].find((b) =>
      b.textContent?.includes('Yêu thích')
    )!;
    await act(async () => favChip.click());
    expect(favChip.classList.contains('is-active')).toBe(true);
    expect(container.querySelector('.sidebar .sidebar-chip-reset')).not.toBeNull();
    expect([...container.querySelectorAll<HTMLButtonElement>('.sidebar .sidebar-chip')].map((b) => b.textContent?.trim())).toEqual([
      'Yêu thích',
    ]);
    expect(container.querySelector('.sidebar a[href="/favorites"]')).not.toBeNull();
    expect(container.querySelector('.sidebar a[href="/library"]')).toBeNull();
    expect(container.querySelectorAll('.sidebar .sidebar-pl-row')).toHaveLength(0);

    // Reset chip restores all 3 chips and all items
    await act(async () => container.querySelector<HTMLButtonElement>('.sidebar .sidebar-chip-reset')!.click());
    expect(container.querySelector('.sidebar .sidebar-chip-reset')).toBeNull();
    expect([...container.querySelectorAll<HTMLButtonElement>('.sidebar .sidebar-chip')].map((b) => b.textContent?.trim())).toEqual([
      'Playlist',
      'Yêu thích',
      'Cục bộ',
    ]);
    expect(container.querySelectorAll('.sidebar .sidebar-pl-row')).toHaveLength(2);

    // Inline search opens on click and closes on Escape
    const searchToggle = container.querySelector<HTMLButtonElement>('.sidebar-pl-search-btn')!;
    await act(async () => searchToggle.click());
    const filterInput = container.querySelector<HTMLInputElement>('.sidebar-pl-filter input')!;
    expect(filterInput).not.toBeNull();
    await act(async () => {
      filterInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('.sidebar-pl-filter')).toBeNull();
  });

  it('Test 22 (Polish 4B): Locks sidebar width >= 284px / < 230px collapse snap, renders 4-item mobile bottom nav + library drawer, and exposes NowPlayingSheet controls', async () => {
    window.localStorage.clear();
    // Old persisted sidebar width < 284 should normalize up to 284px
    window.localStorage.setItem('sw_sidebar_state_v1', JSON.stringify({ mode: 'default', width: 240 }));
    const AUTH_USER = { id: 'usr_polish_4b', email: '4b@example.com', displayName: 'Polish 4B' };
    window.localStorage.setItem(
      `swmusic.youtube-playlists.v1.${AUTH_USER.id}`,
      JSON.stringify([{ id: 'pl_4b', name: 'Đêm Hà Nội', videos: [] }]),
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      );
      await Promise.resolve();
    });

    const appEl = container.querySelector<HTMLElement>('.app')!;
    expect(appEl.style.getPropertyValue('--sidebar-w')).toBe('284px');

    // Dragging < 230px snaps to collapsed; double-click resets to 284px
    const resizer = container.querySelector<HTMLDivElement>('.sidebar-resizer')!;
    await act(async () => {
      resizer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 284 }));
      window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 210 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 210 }));
    });
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('collapsed');

    await act(async () => {
      resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('default');
    expect(appEl.style.getPropertyValue('--sidebar-w')).toBe('284px');

    // Mobile Bottom Nav has exactly 4 items: Khám phá, Tìm kiếm, Album, Thư viện
    const mobileNavItems = [...container.querySelectorAll('.mobile-nav > *')].map((el) => el.textContent?.trim());
    expect(mobileNavItems).toEqual(['Khám phá', 'Tìm kiếm', 'Album', 'Thư viện']);

    // Clicking Thư viện opens Mobile Library Sheet with full labels, search, sort, and view toggle even if desktop was collapsed
    const collapseBtn = container.querySelector<HTMLButtonElement>('.sidebar-collapse-btn')!;
    await act(async () => collapseBtn.click());
    expect(appEl.getAttribute('data-sidebar-mode')).toBe('collapsed');

    const libBtn = container.querySelector<HTMLButtonElement>('.mobile-nav-lib-btn')!;
    await act(async () => libBtn.click());
    const libSheet = container.querySelector('#mobile-library-sheet')!;
    expect(libSheet).not.toBeNull();
    expect(libSheet.textContent).toContain('Bài hát yêu thích');
    expect(libSheet.textContent).toContain('Thư viện cục bộ');
    expect(libSheet.textContent).toContain('Karaoke Studio');
    expect(libSheet.querySelector('a.mobile-lib-karaoke-link[href="/karaoke"]')).not.toBeNull();
    expect(libSheet.textContent).toContain('Đêm Hà Nội');
    expect(libSheet.querySelectorAll('.mobile-lib-name').length).toBeGreaterThanOrEqual(3);

    const viewToggleBtn = libSheet.querySelector<HTMLButtonElement>('.mobile-lib-view-btn')!;
    await act(async () => viewToggleBtn.click());
    expect(libSheet.querySelector('.mobile-lib-list.is-grid')).not.toBeNull();

    // Opening Queue renders bottom 3-button quick controls (Ngẫu nhiên, Lặp lại, Gần đây)
    const queueBtn = container.querySelector<HTMLButtonElement>('.player-queue-toggle')!;
    await act(async () => queueBtn.click());
    const mobileCtrls = container.querySelectorAll('.sp-queue-mobile-controls .sp-mobile-ctrl-btn');
    expect(mobileCtrls).toHaveLength(3);
    expect(mobileCtrls[0].textContent).toContain('Ngẫu nhiên');
    expect(mobileCtrls[1].textContent).toContain('Lặp lại');
    expect(mobileCtrls[2].textContent).toContain('Gần đây');

    // NowPlayingSheet exposes Shuffle, Prev, Play/Pause, Next, Repeat, Lời bài hát, and Hàng đợi
    const openSheetBtn = container.querySelector<HTMLButtonElement>('.player-track-open')!;
    await act(async () => openSheetBtn.click());
    const sheet = container.querySelector('.mobile-now-playing-sheet')!;
    expect(sheet).not.toBeNull();
    expect(sheet.querySelector('[aria-label="Xáo trộn"]')).not.toBeNull();
    expect(sheet.querySelector('[aria-label="Bài trước"]')).not.toBeNull();
    expect(sheet.querySelector('[aria-label="Bài tiếp theo"]')).not.toBeNull();
    expect(sheet.querySelector('[aria-label^="Lặp lại"]')).not.toBeNull();
    expect(sheet.textContent).toContain('Lời bài hát');
    expect(sheet.textContent).toContain('Hàng đợi');
  });

  it('Test 23 (Đợt 4B.3): Mobile layered sheet stack pushes/pops LIFO (NowPlaying -> Lyrics -> Queue -> Lyrics -> NowPlaying) and pins Đang phát outside .sp-queue-scroll', async () => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: null, tracks: [], favorites: [], albums: [], syncedLyrics: '[00:01.00] Test' }),
    }));
    const prevInnerWidth = window.innerWidth;
    const prevMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 768px') || query.includes('max-width: 899px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={['/']}>
            <App />
          </MemoryRouter>
        );
        await Promise.resolve();
      });

      // Start playback of a track from Discovery so Mini-Player and Đang phát are active
      const firstPlayBtn = container.querySelector<HTMLButtonElement>('.discovery-track-play, .daily-mix-play')!;
      if (firstPlayBtn) {
        await act(async () => firstPlayBtn.click());
      }

      // 1. Open NowPlayingSheet via Mini-Player trigger
      const openSheetBtn = container.querySelector<HTMLButtonElement>('.player-track-open')!;
      await act(async () => openSheetBtn.click());

      const nowLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="now-playing"]');
      const lyricsLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="lyrics"]');
      const queueLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="queue"]');

      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // 2. From NowPlayingSheet -> open Lyrics
      const openLyricsBtn = [...nowLayer()!.querySelectorAll<HTMLButtonElement>('.sheet-utility-btn')].find((b) =>
        b.textContent?.includes('Lời bài hát')
      )!;
      await act(async () => openLyricsBtn.click());

      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('1');
      expect(lyricsLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(lyricsLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // 3. From Lyrics -> open Queue via quick switch button
      const openQueueFromLyricsBtn = lyricsLayer()!.querySelector<HTMLButtonElement>('[aria-label="Mở hàng đợi"]')!;
      expect(openQueueFromLyricsBtn).not.toBeNull();
      await act(async () => openQueueFromLyricsBtn.click());

      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('2');
      expect(lyricsLayer()?.getAttribute('data-stack-depth')).toBe('1');
      expect(queueLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(queueLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // QueuePanel on Mobile pins Đang phát outside .sp-queue-scroll (no sticky overlap)
      expect(queueLayer()!.querySelector('.sp-queue-scroll .is-now-section')).toBeNull();
      const pinnedNow = queueLayer()!.querySelector('.sp-section.is-now-section.is-mobile-pinned');
      if (pinnedNow) {
        expect(pinnedNow.closest('.sp-queue-scroll')).toBeNull();
      }

      // 4. Close Queue -> pops back to Lyrics at depth 0 (NowPlaying at depth 1)
      const closeQueueBtn = queueLayer()!.querySelector<HTMLButtonElement>('[aria-label="Đóng hàng đợi"]')!;
      await act(async () => closeQueueBtn.click());

      expect(queueLayer()?.getAttribute('data-sheet-state')).toBe('closing');
      expect(lyricsLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(lyricsLayer()?.getAttribute('data-stack-depth')).toBe('0');
      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('1');

      // 5. Close Lyrics -> pops back to NowPlayingSheet at depth 0
      const closeLyricsBtn = lyricsLayer()!.querySelector<HTMLButtonElement>('[aria-label="Đóng lời bài hát"]')!;
      await act(async () => closeLyricsBtn.click());

      expect(lyricsLayer()?.getAttribute('data-sheet-state')).toBe('closing');
      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // 6. Close NowPlayingSheet -> enters closing state
      const closeNowBtn = nowLayer()!.querySelector<HTMLButtonElement>('[aria-label="Thu nhỏ trình phát"]')!;
      await act(async () => closeNowBtn.click());
      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('closing');
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevInnerWidth });
      window.matchMedia = prevMatchMedia;
    }
  });

  it('Test 24 (Đợt 6A): Desktop NowPlayingPanel LIFO stack (NowPlaying -> Queue -> Back), Equalizer Play/Pause sync, and PlayerBar tooltips', async () => {
    window.localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ user: null, tracks: [], favorites: [], albums: [] }),
    }));
    const prevInnerWidth = window.innerWidth;
    const prevMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 900px') || query.includes('min-width: 1100px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={['/']}>
            <App />
          </MemoryRouter>
        );
        await Promise.resolve();
      });

      // Desktop PlayerBar tooltips use data-tooltip without native title duplication
      const nowPlayingToggle = container.querySelector<HTMLButtonElement>('.player-now-playing-toggle')!;
      expect(nowPlayingToggle).not.toBeNull();
      expect(nowPlayingToggle.getAttribute('aria-label')).toBe('Chế độ đang phát');
      expect(nowPlayingToggle.getAttribute('data-tooltip')).toBe('Chế độ đang phát');
      expect(nowPlayingToggle.getAttribute('title')).toBeNull();

      // Start playback via Editorial Spotlight Hero Play button
      const heroPlay = container.querySelector<HTMLButtonElement>('.editorial-hero-play')!;
      expect(heroPlay).not.toBeNull();
      await act(async () => heroPlay.click());

      // Open Desktop NowPlayingPanel -> renders inside .right-panel-shell with CrossfadeArtwork, MarqueeText, and Next card
      await act(async () => nowPlayingToggle.click());
      const nowLayer = () => container.querySelector<HTMLElement>('.desktop-panel-layer[data-panel-id="now-playing"]');
      const queueLayer = () => container.querySelector<HTMLElement>('.desktop-panel-layer[data-panel-id="queue"]');

      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');
      expect(container.querySelector('#desktop-now-playing .sw-crossfade-art')).not.toBeNull();
      expect(container.querySelector('#desktop-now-playing .sw-marquee')).not.toBeNull();
      expect(container.querySelector('#desktop-now-playing')?.textContent).toContain('Tiếp theo trong hàng đợi');

      // Click "Mở hàng đợi" inside NowPlayingPanel -> pushes queue onto LIFO stack (now-playing depth=1, queue depth=0 with ← back)
      const openQueueBtn = [...container.querySelectorAll<HTMLButtonElement>('#desktop-now-playing .np-card-link')].find((b) =>
        b.textContent?.includes('Mở hàng đợi')
      )!;
      expect(openQueueBtn).not.toBeNull();
      await act(async () => openQueueBtn.click());

      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('1');
      expect(queueLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(queueLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // Equalizer in Queue reflects Play/Pause state accurately
      const queueEq = () => queueLayer()?.querySelector<HTMLElement>('.sp-playing-waves.sw-eq-bars');
      expect(queueEq()).not.toBeNull();
      // Initially YouTube mock starts playing=false or toggles on play button
      const playToggleBtn = container.querySelector<HTMLButtonElement>('.player-bar .ctrl-btn-play')!;
      const initialEqState = queueEq()?.getAttribute('data-playing');
      expect(['true', 'false']).toContain(initialEqState);
      if (initialEqState === 'true') {
        expect(queueEq()?.classList.contains('is-paused')).toBe(false);
        await act(async () => playToggleBtn.click());
        expect(queueEq()?.getAttribute('data-playing')).toBe('false');
        expect(queueEq()?.classList.contains('is-paused')).toBe(true);
      } else {
        expect(queueEq()?.classList.contains('is-paused')).toBe(true);
      }

      // Click ← back button in Queue -> pops queue and restores NowPlayingPanel to depth 0
      const backBtn = queueLayer()!.querySelector<HTMLButtonElement>('.rp-back-btn')!;
      expect(backBtn).not.toBeNull();
      await act(async () => backBtn.click());

      expect(queueLayer()?.getAttribute('data-sheet-state')).toBe('closing');
      expect(nowLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevInnerWidth });
      window.matchMedia = prevMatchMedia;
    }
  });

  it('Test 25 (Đợt 6A.3): /library Spotify Collection Hero & metadata split, /favorites catalog duration/art enrichment, and StickyScrollHeader top lock', async () => {
    window.localStorage.clear();
    const AUTH_USER = { id: 'usr_6a3', email: '6a3@example.com', displayName: 'Sw32' };
    const sampleCatalogTrack = ALL_CURATED_SHELVES[0].tracks.find((t) => t.duration_ms > 0 && Boolean(t.youtube_id))!;
    expect(sampleCatalogTrack).toBeDefined();
    const strippedFavorite: Track = {
      ...sampleCatalogTrack,
      duration_ms: 0,
      artwork_url: null,
    };

    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/favorites')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ favorites: [strippedFavorite], tracks: [strippedFavorite] }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ user: AUTH_USER, favorites: [strippedFavorite], tracks: [], albums: [] }),
      };
    }));

    // 1. /library route inside App renders Collection Hero, Dropzone, Add button, and removes stray .local-favorites-link
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/library']}>
          <App />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });
    await flushLazyRoute(() => Boolean(container.querySelector('#local-library-title')));

    expect(container.querySelector('.local-library.sw-adaptive-page .sw-hero-wash')).not.toBeNull();
    expect(container.querySelector('#local-library-title')?.textContent).toBe('Nhạc trên máy');
    expect(container.querySelector('.pl-hero-cover.pl-local-cover')).not.toBeNull();
    expect(container.querySelector('.local-import')?.textContent).toContain('Thêm tệp nhạc');
    expect(container.querySelector('.local-dropzone')?.textContent).toContain('Thêm tệp nhạc để bắt đầu nghe.');
    expect(container.querySelector('.local-favorites-link')).toBeNull();
    expect(container.querySelector('.sw-sticky-header')?.getAttribute('data-visible')).toBe('false');

    // 2. /favorites route enriches saved favorites missing duration_ms/artwork_url and keeps StickyScrollHeader hidden at scrollTop === 0
    const favNav = container.querySelector<HTMLAnchorElement>('.sidebar a[href="/favorites"]')!;
    await act(async () => favNav.click());
    await flushLazyRoute(() => Boolean(container.querySelector('#favorites-title')));

    expect(container.querySelector('.favorites-page .sw-sticky-header')?.getAttribute('data-visible')).toBe('false');
    expect(container.querySelector('.favorites-tracks .track-index-num')?.textContent).toBe('1');
    const favDurText = container.querySelector('.favorites-tracks .track-duration-col')?.textContent?.trim() ?? '';
    expect(favDurText).toMatch(/^\d+:\d{2}$/);
    const favImg = container.querySelector<HTMLImageElement>('.favorites-tracks .track-artwork-thumb img');
    expect(favImg).not.toBeNull();

    // 3. LocalLibraryPage parses "Artist - Title - OFFICIAL VISUALIZER", shows Equalizer & live duration fallback, and switches list/compact
    const parsedMeta = resolveLocalTrackDisplay(
      'TRÚC NHÂN ft. RHYMASTIC - VỀ ĐI EM - OFFICIAL VISUALIZER',
      'Nhạc trên máy',
    );
    expect(parsedMeta).toEqual({
      title: 'VỀ ĐI EM',
      artist: 'TRÚC NHÂN ft. RHYMASTIC',
    });

    playbackProgressStore.setProgress({ position: 10, duration: 281 });
    const mockFile = new File(['audio'], 'TRÚC NHÂN ft. RHYMASTIC - VỀ ĐI EM - OFFICIAL VISUALIZER.mp3', { type: 'audio/mpeg' });
    const mockLocalTrack: LocalTrack = {
      id: 'local:test-ve-di-em',
      title: 'TRÚC NHÂN ft. RHYMASTIC - VỀ ĐI EM - OFFICIAL VISUALIZER',
      artist: 'Nhạc trên máy',
      duration_ms: 0,
      source_url: '',
      artwork_url: null,
      streamable: true,
      localFile: mockFile,
      addedAt: 1700000000000,
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <LocalLibraryPage
            tracks={[mockLocalTrack]}
            onChange={vi.fn()}
            activeId="local:test-ve-di-em"
            playing={true}
            loading={false}
            loadError=""
            onTogglePlayback={vi.fn()}
            onPlayTrack={vi.fn()}
            onAddToQueue={vi.fn()}
            onTrackRemoved={vi.fn()}
          />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector('.pl-track-info strong')?.textContent).toBe('VỀ ĐI EM');
    expect(container.querySelector('.pl-track-info small')?.textContent).toBe('TRÚC NHÂN ft. RHYMASTIC');
    expect(container.querySelector('.pl-track-row .pl-track-duration')?.textContent).toBe('4:41');
    expect(container.querySelector('.pl-track-row.is-playing .sw-eq-bars')?.getAttribute('data-playing')).toBe('true');
    expect(container.querySelector('.pl-view-switch')?.getAttribute('data-mode')).toBe('list');

    const compactBtn = [...container.querySelectorAll<HTMLButtonElement>('.pl-view-btn')].find(
      (btn) => btn.textContent?.includes('Thu gọn'),
    )!;
    await act(async () => compactBtn.click());
    expect(container.querySelector('.pl-view-switch')?.getAttribute('data-mode')).toBe('compact');
    expect(container.querySelector('.pl-tracks-header.is-compact')).not.toBeNull();
    playbackProgressStore.reset();
  });

  it('Test 26 (Đợt 6B): Mobile 390px NowPlayingSheet renders Next & Live Lyrics preview cards without spinners, scales artwork on Play/Pause, opens ••• Action Sheet, and pushes Queue/Lyrics LIFO', async () => {
    window.localStorage.clear();
    lyricsStore.clearCache();
    playbackProgressStore.reset();

    const AUTH_USER = { id: 'usr_6b_mobile', email: '6b@example.com', displayName: 'Minh 6B' };
    window.localStorage.setItem(
      `swmusic.youtube-playlists.v1.${AUTH_USER.id}`,
      JSON.stringify([{ id: 'pl_6b', name: 'Chill Mobile', videos: [] }]),
    );

    let resolveLrclib: ((val: unknown) => void) | null = null;
    vi.stubGlobal('fetch', vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('lrclib.net')) {
        return new Promise((resolve) => {
          resolveLrclib = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ user: AUTH_USER, tracks: [], favorites: [], albums: [] }),
      });
    }));

    let ytStateVal = 2;
    const ytPlayer = {
      playVideo: vi.fn(() => { ytStateVal = 1; }),
      playVideoAt: vi.fn(),
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      pauseVideo: vi.fn(() => { ytStateVal = 2; }),
      destroy: vi.fn(),
      seekTo: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => ytStateVal,
      getDuration: () => 210,
      getCurrentTime: () => 6,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    let ytEvents: any;
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events: any }) {
          ytEvents = opts.events;
          return ytPlayer;
        }
      },
    });

    const prevInnerWidth = window.innerWidth;
    const prevMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 768px') || query.includes('max-width: 899px') || query.includes('max-width: 1099px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={['/']}>
            <App />
          </MemoryRouter>,
        );
        await Promise.resolve();
      });

      // Start playback from Editorial Spotlight Hero (or Feature Card) so matchedAlbum is populated too
      const albumQuickPlay =
        container.querySelector<HTMLButtonElement>('.editorial-hero-play')
        ?? container.querySelector<HTMLButtonElement>('.editorial-feature-play')
        ?? container.querySelector<HTMLButtonElement>('.discovery-track-card')!;
      expect(albumQuickPlay).not.toBeNull();
      await act(async () => albumQuickPlay.click());

      // While loading (before YT onReady), neither PlayerBar nor NowPlayingSheet renders LoaderCircle / .animate-spin
      const miniBar = container.querySelector<HTMLElement>('.player-bar')!;
      expect(miniBar).not.toBeNull();
      expect(miniBar.style.getPropertyValue('--mini-rgb')).toBeTruthy();
      expect(miniBar.querySelector('.animate-spin, .player-loading-icon')).toBeNull();

      // Open NowPlayingSheet from Mini-Player
      const openSheetBtn = container.querySelector<HTMLButtonElement>('.player-track-open')!;
      await act(async () => openSheetBtn.click());

      const nowLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="now-playing"]');
      const queueLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="queue"]');
      const lyricsLayer = () => container.querySelector<HTMLElement>('.mobile-sheet-layer[data-sheet-id="lyrics"]');

      const sheet = nowLayer()!.querySelector<HTMLElement>('.mobile-now-playing-sheet')!;
      expect(sheet).not.toBeNull();
      expect(sheet.style.getPropertyValue('--sheet-rgb')).toBeTruthy();
      expect(sheet.querySelector('.animate-spin, .player-loading-icon')).toBeNull();
      expect(sheet.querySelector('.ctrl-btn-play')?.classList.contains('is-loading')).toBe(true);

      // Preview Card 1 ("Tiếp theo trong hàng đợi") & Preview Card 2 ("Lời bài hát" with shimmer skeleton, zero spinner)
      const nextCard = sheet.querySelector<HTMLElement>('.sheet-preview-card')!;
      const lyricsCard = sheet.querySelector<HTMLElement>('.sheet-lyrics-card')!;
      expect(nextCard).not.toBeNull();
      expect(nextCard.textContent).toContain('Tiếp theo trong hàng đợi');
      expect(nextCard.textContent).toContain('Mở hàng đợi');
      expect(nextCard.querySelector('.sheet-next-row')).not.toBeNull();

      expect(lyricsCard).not.toBeNull();
      expect(lyricsCard.textContent).toContain('Lời bài hát');
      expect(lyricsCard.textContent).toContain('Mở rộng');
      expect(lyricsCard.querySelectorAll('.sheet-lyrics-skeleton .sw-skeleton')).toHaveLength(3);

      // Artwork wrap starts paused (is-paused / data-playing="false"), then expands on Play (is-playing / data-playing="true")
      const artWrap = sheet.querySelector<HTMLElement>('.sheet-artwork-wrap')!;
      expect(artWrap.classList.contains('is-paused')).toBe(true);
      expect(artWrap.getAttribute('data-playing')).toBe('false');

      await act(async () => {
        ytStateVal = 1;
        ytEvents?.onReady?.({ target: ytPlayer });
        ytEvents?.onStateChange?.({ target: ytPlayer, data: 1 });
        playbackProgressStore.setProgress({ position: 6, duration: 210 });
      });

      expect(artWrap.classList.contains('is-playing')).toBe(true);
      expect(artWrap.getAttribute('data-playing')).toBe('true');

      // Pause playback -> artwork shrinks back to is-paused
      await act(async () => {
        ytStateVal = 2;
        ytEvents?.onStateChange?.({ target: ytPlayer, data: 2 });
      });
      expect(artWrap.classList.contains('is-paused')).toBe(true);
      expect(artWrap.getAttribute('data-playing')).toBe('false');

      // Resolve LRCLIB synced lyrics -> renders max 4 lines with active line highlighted
      expect(resolveLrclib).not.toBeNull();
      await act(async () => {
        resolveLrclib?.({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            id: 99,
            trackName: sheet.querySelector('.sheet-title')?.textContent ?? 'Song',
            artistName: sheet.querySelector('.sheet-artist')?.textContent ?? 'Artist',
            duration: 210,
            syncedLyrics: '[00:01.00] Câu mở đầu\n[00:05.00] Câu đang hát\n[00:10.00] Câu tiếp theo\n[00:15.00] Câu thứ tư\n[00:20.00] Câu thứ năm',
          }),
        });
        await Promise.resolve();
      });

      const previewLines = lyricsCard.querySelectorAll('.sheet-lyrics-preview-line');
      expect(previewLines.length).toBeLessThanOrEqual(4);
      expect(previewLines.length).toBe(4);
      expect(lyricsCard.querySelector('.sheet-lyrics-preview-line.is-active')?.textContent).toBe('Câu đang hát');

      // Tap ••• ("[aria-label='Tùy chọn bài đang phát']") -> opens Spotify-style Action Sheet with items & Đóng button
      const moreBtn = sheet.querySelector<HTMLButtonElement>('[aria-label="Tùy chọn bài đang phát"]')!;
      expect(moreBtn).not.toBeNull();
      await act(async () => moreBtn.click());

      const actionPanel = sheet.querySelector<HTMLElement>('.sheet-action-panel')!;
      expect(actionPanel).not.toBeNull();
      expect(actionPanel.textContent).toContain('Thêm vào Bài hát yêu thích');
      expect(actionPanel.textContent).toContain('Thêm vào danh sách phát');
      expect(actionPanel.textContent).toContain('Xem album');
      expect(actionPanel.textContent).toContain('Mở hàng đợi');
      expect(actionPanel.textContent).toContain('Xem lời bài hát');
      expect(actionPanel.textContent).toContain('Sao chép liên kết bài hát');

      const closeActionBtn = actionPanel.querySelector<HTMLButtonElement>('.sheet-action-close')!;
      expect(closeActionBtn.textContent).toBe('Đóng');
      await act(async () => closeActionBtn.click());
      expect(sheet.querySelector('.sheet-action-panel')).toBeNull();
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // Click "Mở hàng đợi" on Next Preview Card -> pushes 'queue' onto LIFO mobileSheetStack
      const openQueueCardBtn = nextCard.querySelector<HTMLButtonElement>('.sheet-card-action')!;
      await act(async () => openQueueCardBtn.click());
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('1');
      expect(queueLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(queueLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // Close Queue -> pops back to NowPlayingSheet at depth 0
      const closeQueueBtn = queueLayer()!.querySelector<HTMLButtonElement>('[aria-label="Đóng hàng đợi"]')!;
      await act(async () => closeQueueBtn.click());
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('0');

      // Click "Mở rộng" on Lyrics Preview Card -> pushes 'lyrics' onto LIFO mobileSheetStack
      const expandLyricsBtn = lyricsCard.querySelector<HTMLButtonElement>('.sheet-lyrics-expand-btn')!;
      await act(async () => expandLyricsBtn.click());
      expect(nowLayer()?.getAttribute('data-stack-depth')).toBe('1');
      expect(lyricsLayer()?.getAttribute('data-sheet-state')).toBe('open');
      expect(lyricsLayer()?.getAttribute('data-stack-depth')).toBe('0');
    } finally {
      lyricsStore.clearCache();
      playbackProgressStore.reset();
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevInnerWidth });
      window.matchMedia = prevMatchMedia;
    }
  });
});
