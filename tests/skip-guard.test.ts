import {describe, it, expect, vi, beforeEach} from 'vitest';
import {PlayerEngine} from '../apps/web/src/player/engine';
import type {Track} from '@swmusic/contracts';

class FakeAudio extends EventTarget {
  currentTime = 0;
  duration = 180;
  paused = true;
  ended = false;
  seeking = false;
  readyState = 4;
  volume = 1;
  src = '';
  error = null;
  load() {}
  removeAttribute() {}
  pause() {
    this.paused = true;
  }
  async play() {
    this.paused = false;
  }
}

describe('Player Engine Auto-Skip Guard', () => {
  beforeEach(() => {
    vi.stubGlobal('Audio', FakeAudio);
  });

  it('prevents cascading auto-skip loops when tracks trigger rapid completions', async () => {
    const nextMock = vi.fn();
    const player = new PlayerEngine();
    player.setTransportHandlers(nextMock);

    const testTrack: Track = {
      id: 'test_track_1',
      provider: 'youtube',
      youtube_id: 'kPa7bsKwL-c',
      title: 'Test Track',
      artist: 'Test Artist',
      duration_ms: 30000,
      source_url: 'https://www.youtube.com/watch?v=kPa7bsKwL-c',
      artwork_url: 'https://i.ytimg.com/vi/kPa7bsKwL-c/hqdefault.jpg',
      streamable: true,
      analytics_allowed: false
    };

    await player.load(testTrack);

    const engineInstance = player as unknown as {
      triggerNext: () => void;
      consecutiveSkips: number;
    };

    // First skip -> allowed
    engineInstance.triggerNext();
    expect(nextMock).toHaveBeenCalledTimes(1);

    // Second rapid skip -> allowed
    engineInstance.triggerNext();
    expect(nextMock).toHaveBeenCalledTimes(2);

    // Third rapid skip -> allowed
    engineInstance.triggerNext();
    expect(nextMock).toHaveBeenCalledTimes(3);

    // Fourth rapid skip (consecutiveSkips >= 3 within 1.8s) -> HALTS!
    engineInstance.triggerNext();
    // nextMock should NOT be called the 4th time because protection triggered!
    expect(nextMock).toHaveBeenCalledTimes(3);

    const snapshot = player.getSnapshot();
    expect(snapshot.playing).toBe(false);
    expect(snapshot.error).toContain('Đã dừng tự động bỏ qua');
  });
});
