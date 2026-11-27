// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';

type MockPlayerSnapshot = {
  track: Track | null;
  phase: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  playing: boolean;
  position: number;
  duration: number;
  error: string | null;
};

const engineMock = vi.hoisted(() => {
  let snapshot: MockPlayerSnapshot = {
    track: null,
    phase: 'idle',
    playing: false,
    position: 0,
    duration: 0,
    error: null,
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(next: Partial<MockPlayerSnapshot>) {
      snapshot = { ...snapshot, ...next };
      listeners.forEach((fn) => fn());
    },
    reset() {
      snapshot = {
        track: null,
        phase: 'idle',
        playing: false,
        position: 0,
        duration: 0,
        error: null,
      };
      listeners.clear();
    },
    seek: vi.fn(),
  };
});

vi.mock('./engine', () => ({
  player: {
    getSnapshot: engineMock.getSnapshot,
    subscribe: engineMock.subscribe,
    seek: engineMock.seek,
  },
}));

import {
  playbackProgressStore,
  useDiscretePlayerState,
  usePlaybackPosition,
  usePlaybackProgress,
  usePlaybackProgressSelector,
} from './playbackProgressStore';

describe('playbackProgressStore', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    engineMock.reset();
    playbackProgressStore.reset();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    playbackProgressStore.reset();
  });

  it('updates snapshot, deduplicates sub-threshold deltas, and resets cleanly', () => {
    const listener = vi.fn();
    const unsubscribe = playbackProgressStore.subscribe(listener);

    expect(playbackProgressStore.getSnapshot()).toEqual({
      position: 0,
      duration: 0,
      buffered: 0,
    });

    playbackProgressStore.setProgress({ position: 12.5, duration: 210, buffered: 45 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(playbackProgressStore.getSnapshot()).toEqual({
      position: 12.5,
      duration: 210,
      buffered: 45,
    });

    // Sub-threshold delta (< 0.01s) and identical values must not notify listeners
    playbackProgressStore.setProgress({ position: 12.504, duration: 210.002 });
    expect(listener).toHaveBeenCalledTimes(1);

    // Exact zero reset from non-zero sub-epsilon value or normal progress notifies listeners
    playbackProgressStore.setProgress({ position: 0 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(playbackProgressStore.getSnapshot().position).toBe(0);

    // Non-finite or negative inputs are clamped safely to 0
    playbackProgressStore.setProgress({ position: -5, duration: Number.NaN });
    expect(playbackProgressStore.getSnapshot()).toEqual({
      position: 0,
      duration: 0,
      buffered: 45,
    });

    playbackProgressStore.reset();
    expect(playbackProgressStore.getSnapshot()).toEqual({
      position: 0,
      duration: 0,
      buffered: 0,
    });

    // Reset when already at zero is a no-op
    const callsAfterFirstReset = listener.mock.calls.length;
    playbackProgressStore.reset();
    expect(listener).toHaveBeenCalledTimes(callsAfterFirstReset);

    unsubscribe();
  });

  it('updates progress subscribers without re-rendering sibling or discrete-player components', () => {
    const sampleTrack: Track = {
      id: 'track-60fps',
      provider: 'incompetech',
      title: '60fps Test Track',
      artist: 'Test Artist',
      duration_ms: 180000,
      source_url: 'https://example.com/60fps.mp3',
      artwork_url: null,
      streamable: true,
      analytics_allowed: true,
    };

    let siblingRenderCount = 0;
    let discreteRenderCount = 0;
    let progressRenderCount = 0;
    let quantizedPositionRenderCount = 0;

    function SiblingShell() {
      siblingRenderCount += 1;
      return createElement('div', { 'data-testid': 'sibling-shell' }, 'Static App Shell');
    }

    function DiscreteHeader() {
      discreteRenderCount += 1;
      const discrete = useDiscretePlayerState();
      return createElement(
        'div',
        { 'data-testid': 'discrete-header' },
        `${discrete.track?.title ?? 'none'}:${discrete.playing ? 'playing' : 'paused'}`,
      );
    }

    function ProgressClock() {
      progressRenderCount += 1;
      const { position, duration } = usePlaybackProgress();
      return createElement(
        'div',
        { 'data-testid': 'progress-clock' },
        `${position.toFixed(1)}/${duration.toFixed(1)}`,
      );
    }

    function QuantizedSeconds() {
      quantizedPositionRenderCount += 1;
      const wholeSec = usePlaybackPosition(1);
      const floored = usePlaybackProgressSelector((snap) => Math.floor(snap.position));
      return createElement('div', { 'data-testid': 'quantized-sec' }, `${wholeSec}:${floored}`);
    }

    function Harness() {
      return createElement(
        'div',
        null,
        createElement(SiblingShell),
        createElement(DiscreteHeader),
        createElement(ProgressClock),
        createElement(QuantizedSeconds),
      );
    }

    act(() => {
      root.render(createElement(Harness));
    });

    expect(siblingRenderCount).toBe(1);
    expect(discreteRenderCount).toBe(1);
    expect(progressRenderCount).toBe(1);
    expect(quantizedPositionRenderCount).toBe(1);

    // 1. Emit discrete track load + playing state
    act(() => {
      engineMock.emit({ track: sampleTrack, phase: 'playing', playing: true, duration: 180 });
      playbackProgressStore.setProgress({ position: 0.2, duration: 180 });
    });

    expect(siblingRenderCount).toBe(1);
    expect(discreteRenderCount).toBe(2);
    expect(progressRenderCount).toBe(2);
    // Still inside second 0 (Math.floor(0.2) === 0), so quantized component skips re-render!
    expect(quantizedPositionRenderCount).toBe(1);

    // 2. Simulate continuous 60fps progress ticks & engine timeupdate emissions
    act(() => {
      for (const pos of [0.35, 0.5, 0.75, 0.9, 1.1, 1.4, 1.8]) {
        engineMock.emit({ position: pos, duration: 180 });
        playbackProgressStore.setProgress({ position: pos, duration: 180 });
      }
    });

    expect(host.querySelector('[data-testid="progress-clock"]')?.textContent).toBe('1.8/180.0');
    expect(host.querySelector('[data-testid="quantized-sec"]')?.textContent).toBe('1:1');
    expect(host.querySelector('[data-testid="discrete-header"]')?.textContent).toBe('60fps Test Track:playing');

    // Sibling and discrete components did NOT re-render during all 7 progress ticks!
    expect(siblingRenderCount).toBe(1);
    expect(discreteRenderCount).toBe(2);
    expect(progressRenderCount).toBeGreaterThan(2);
    // Quantized component only re-rendered when crossing whole second 0 -> 1
    expect(quantizedPositionRenderCount).toBe(2);
  });
});
