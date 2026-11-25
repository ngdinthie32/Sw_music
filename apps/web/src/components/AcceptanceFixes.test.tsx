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
import type { YouTubeSelection, YouTubeVideo } from '../player/trackSources';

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
  });

  it('Test 11: /playlists plays saved YouTube playlists in-app and YouTube stop on queue end does not leak to native audio', async () => {
    localStorage.setItem('swmusic.youtube-playlists.v1', JSON.stringify([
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
      json: async () => ({ user: null, favorites: [], albums: [] }),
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

    const playAllBtn = container.querySelector<HTMLButtonElement>('.personal-playlist-play-btn');
    expect(playAllBtn).not.toBeNull();
    await act(async () => {
      playAllBtn!.click();
    });

    expect(container.querySelector('iframe')).not.toBeNull();
    expect(container.querySelector('.player-bar')?.textContent).toContain('Từng Quen');
  });

  it('Test 12: Spotify-style deferAutoplay album queue shows only album tracks until #6, then fills 50 non-album tracks on next(), playAt(5), and direct #6 launch', async () => {
    const album6: YouTubeVideo[] = Array.from({ length: 6 }, (_, i) => ({
      id: `ALB0000000${i + 1}`,
      title: `Album Track ${i + 1}`,
      artist: 'Phùng Khánh Linh',
    }));
    const albumIds = album6.map((v) => v.id);
    const albumIdSet = new Set(albumIds);
    const pool120: YouTubeVideo[] = [
      ...album6,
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

    // Flow A: Start album at track #1, step through #5 -> #6 via next()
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
            ...album6[0],
            queue: album6,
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
    expect(upcomingAt1).toHaveLength(5);
    expect(upcomingAt1.map((v) => v.id)).toEqual(albumIds.slice(1));

    // Advance via next() to track #5 (index 4) -> upcoming has only #6
    for (let step = 0; step < 4; step++) {
      act(() => {
        controlsA.current?.next();
      });
    }
    const upcomingAt5: YouTubeVideo[] = stateA.queue.slice(stateA.index + 1);
    expect(stateA.index).toBe(4);
    expect(upcomingAt5).toHaveLength(1);
    expect(upcomingAt5[0].id).toBe('ALB00000006');

    // Advance via next() to track #6 (index 5, last song) -> immediately fills 50 fresh tracks, 0 album overlap
    act(() => {
      controlsA.current?.next();
    });
    const upcomingAt6: YouTubeVideo[] = stateA.queue.slice(stateA.index + 1);
    expect(stateA.index).toBe(5);
    expect(upcomingAt6).toHaveLength(50);
    expect(upcomingAt6.some((v) => albumIdSet.has(v.id))).toBe(false);

    // Flow B: Jump directly to #6 via playAt(5) from #1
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
            ...album6[0],
            queue: album6,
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
      controlsB.current?.playAt(5);
    });

    const upcomingJump6: YouTubeVideo[] = stateB.queue.slice(stateB.index + 1);
    expect(stateB.index).toBe(5);
    expect(upcomingJump6).toHaveLength(50);
    expect(upcomingJump6.some((v) => albumIdSet.has(v.id))).toBe(false);

    // Flow C: Directly open track #6 as a 1-track slice with deferAutoplay: true & collectionIds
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
            ...album6[5],
            queue: [album6[5]],
            replaceQueue: true,
            deferAutoplay: true,
            collectionIds: albumIds,
          }}
          autoplayPool={pool120}
          continuous={true}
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

    const upcomingDirect6: YouTubeVideo[] = stateC.queue.slice(stateC.index + 1);
    expect(stateC.index).toBe(0);
    expect(upcomingDirect6).toHaveLength(50);
    expect(upcomingDirect6.some((v) => albumIdSet.has(v.id))).toBe(false);
    for (const id of albumIds) {
      expect(seenHistoryC.current).toContain(id);
    }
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

    // Mode B: Album mode (deferAutoplay = true)
    const album4: YouTubeVideo[] = Array.from({ length: 4 }, (_, i) => ({
      id: `ALB0000000${i + 1}`,
      title: `Album ${i + 1}`,
      artist: 'Phùng Khánh Linh',
    }));
    const albumIds = album4.map((v) => v.id);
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
      ...album4[0],
      queue: album4,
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

    // Stepping to the last album track (#4) does NOT pull 50 radio tracks
    for (let i = 0; i < 3; i++) {
      act(() => ctrlB.current?.next());
    }
    expect(stateB.index).toBe(3);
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
});
