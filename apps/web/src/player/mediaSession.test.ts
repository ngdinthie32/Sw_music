import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { clearMediaSession, syncMediaSession } from './mediaSession';

const SAMPLE_TRACK: Track = {
  id: 'yt-abc12345678',
  title: 'Giữa Một Vạn Người',
  artist: 'Phùng Khánh Linh',
  album: 'CITOPIA',
  duration_ms: 215000,
  provider: 'youtube',
  youtube_id: 'abc12345678',
  artwork_url: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
  source_url: 'https://www.youtube.com/watch?v=abc12345678',
  streamable: true,
};

describe('mediaSession', () => {
  const originalMediaSession = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
  const originalMediaMetadata = globalThis.MediaMetadata;

  let handlers: Record<string, ((details?: MediaSessionActionDetails) => void) | null>;
  let setPositionState: ReturnType<typeof vi.fn>;
  let mockSession: {
    metadata: unknown;
    playbackState: MediaSessionPlaybackState;
    setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => void;
    setPositionState: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    handlers = {};
    setPositionState = vi.fn();
    mockSession = {
      metadata: null,
      playbackState: 'none',
      setActionHandler: vi.fn((action, handler) => {
        handlers[action] = handler;
      }),
      setPositionState,
    };
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: mockSession,
    });
    class FakeMediaMetadata {
      title: string;
      artist: string;
      album: string;
      artwork: MediaImage[];
      constructor(init: MediaMetadataInit) {
        this.title = init.title ?? '';
        this.artist = init.artist ?? '';
        this.album = init.album ?? '';
        this.artwork = [...(init.artwork ?? [])];
      }
    }
    vi.stubGlobal('MediaMetadata', FakeMediaMetadata);
  });

  afterEach(() => {
    if (originalMediaSession) {
      Object.defineProperty(navigator, 'mediaSession', originalMediaSession);
    }
    vi.stubGlobal('MediaMetadata', originalMediaMetadata);
  });

  it('syncs metadata, playbackState, positionState, and action handlers safely', () => {
    const onPlay = vi.fn();
    const onPause = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onSeekTo = vi.fn();

    syncMediaSession({
      track: SAMPLE_TRACK,
      playing: true,
      position: 42,
      duration: 215,
      hasNext: true,
      hasPrev: true,
      onPlay,
      onPause,
      onPrev,
      onNext,
      onSeekTo,
    });

    expect(mockSession.playbackState).toBe('playing');
    expect(mockSession.metadata).toMatchObject({
      title: 'Giữa Một Vạn Người',
      artist: 'Phùng Khánh Linh',
      album: 'CITOPIA',
      artwork: [{ src: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg' }],
    });
    expect(setPositionState).toHaveBeenCalledWith({
      duration: 215,
      playbackRate: 1,
      position: 42,
    });

    handlers.play?.();
    handlers.pause?.();
    handlers.previoustrack?.();
    handlers.nexttrack?.();
    handlers.seekto?.({ action: 'seekto', seekTime: 99 });

    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onSeekTo).toHaveBeenCalledWith(99);
  });

  it('clears metadata and handlers when track is null or cleared', () => {
    syncMediaSession({
      track: SAMPLE_TRACK,
      playing: false,
      onPlay: vi.fn(),
      onPause: vi.fn(),
    });
    expect(mockSession.playbackState).toBe('paused');

    clearMediaSession();
    expect(mockSession.playbackState).toBe('none');
    expect(mockSession.metadata).toBeNull();
    expect(handlers.play).toBeNull();
    expect(handlers.pause).toBeNull();
    expect(handlers.nexttrack).toBeNull();
  });
});
