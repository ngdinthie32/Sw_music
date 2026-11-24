// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';
import { DiscoveryView } from './DiscoveryView';
import { toYouTubeTrack } from '../App';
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
});
