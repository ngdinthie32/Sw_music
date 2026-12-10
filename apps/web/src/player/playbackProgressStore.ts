import { useRef, useSyncExternalStore } from 'react';
import type { Track } from '@swmusic/contracts';
import type { LyricLine } from '../lyrics/sampleLyrics';
import { player } from './engine';

export type PlaybackTrack = Track & {
  localFile?: File;
  lyricLines?: LyricLine[];
  analyticsTrackId?: string;
};

export type PlayerPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';

export interface DiscretePlayerSnapshot {
  track: PlaybackTrack | null;
  phase: PlayerPhase;
  playing: boolean;
  error: string | null;
}

export interface PlaybackProgressSnapshot {
  /** Playback position in seconds (matches PlayerEngine & SeekBar units) */
  position: number;
  /** Track duration in seconds */
  duration: number;
  /** Buffered position in seconds (optional) */
  buffered: number;
}

export interface PlaybackProgressPatch {
  position?: number;
  duration?: number;
  buffered?: number;
}

const PROGRESS_EPSILON_SEC = 0.01;
const MAX_INTERPOLATION_LEAD_SEC = 0.85;

const INITIAL_PROGRESS: PlaybackProgressSnapshot = {
  position: 0,
  duration: 0,
  buffered: 0,
};

let currentProgress: PlaybackProgressSnapshot = INITIAL_PROGRESS;
const progressListeners = new Set<() => void>();

let isInterpolating = false;
let allowInterpolationInActEnv = false;
let anchorPosSec = 0;
let anchorPerfMs = 0;
let rafId: number | null = null;
let visibilityListenerAttached = false;

function nowPerfMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function sanitizeSeconds(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function hasSignificantDelta(next: number, prev: number): boolean {
  if (next === 0 && prev !== 0) return true;
  return Math.abs(next - prev) >= PROGRESS_EPSILON_SEC;
}

function notifyProgressListeners(): void {
  progressListeners.forEach((listener) => {
    listener();
  });
}

function canRunRafInterpolation(): boolean {
  if (!isInterpolating || progressListeners.size === 0) return false;
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  const isActEnv = Boolean((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT);
  if (isActEnv && !allowInterpolationInActEnv) return false;
  return true;
}

function stopRafInterpolation(): void {
  if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(rafId);
  }
  rafId = null;
}

function runRafTick(): void {
  rafId = null;
  if (!canRunRafInterpolation()) return;

  const elapsedSec = Math.max(0, (nowPerfMs() - anchorPerfMs) / 1000);
  const maxDuration = currentProgress.duration > 0 ? currentProgress.duration : Number.POSITIVE_INFINITY;
  const interpolatedPos = Math.min(
    maxDuration,
    anchorPosSec + Math.min(MAX_INTERPOLATION_LEAD_SEC, elapsedSec),
  );

  if (hasSignificantDelta(interpolatedPos, currentProgress.position)) {
    currentProgress = {
      ...currentProgress,
      position: interpolatedPos,
    };
    notifyProgressListeners();
  }

  if (canRunRafInterpolation() && rafId === null) {
    rafId = window.requestAnimationFrame(runRafTick);
  }
}

function ensureVisibilityListener(): void {
  if (visibilityListenerAttached || typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
    return;
  }
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopRafInterpolation();
    } else if (canRunRafInterpolation()) {
      anchorPosSec = currentProgress.position;
      anchorPerfMs = nowPerfMs();
      if (rafId === null) {
        rafId = window.requestAnimationFrame(runRafTick);
      }
    }
  });
}

function syncRafLoop(): void {
  ensureVisibilityListener();
  if (!canRunRafInterpolation()) {
    stopRafInterpolation();
    return;
  }
  if (rafId === null) {
    rafId = window.requestAnimationFrame(runRafTick);
  }
}

export const playbackProgressStore = {
  getSnapshot(): PlaybackProgressSnapshot {
    return currentProgress;
  },

  subscribe(listener: () => void): () => void {
    const wasEmpty = progressListeners.size === 0;
    progressListeners.add(listener);
    if (wasEmpty && isInterpolating) {
      anchorPosSec = currentProgress.position;
      anchorPerfMs = nowPerfMs();
      syncRafLoop();
    }
    return () => {
      progressListeners.delete(listener);
      if (progressListeners.size === 0) {
        stopRafInterpolation();
      }
    };
  },

  setInterpolating(playing: boolean, options?: { allowInActEnv?: boolean }): void {
    if (options?.allowInActEnv !== undefined) {
      allowInterpolationInActEnv = Boolean(options.allowInActEnv);
    }
    const nextPlaying = Boolean(playing);
    isInterpolating = nextPlaying;
    anchorPosSec = currentProgress.position;
    anchorPerfMs = nowPerfMs();
    if (!nextPlaying) {
      stopRafInterpolation();
      return;
    }
    syncRafLoop();
  },

  setProgress(patch: PlaybackProgressPatch): void {
    const nextPosition = sanitizeSeconds(patch.position, currentProgress.position);
    const nextDuration = sanitizeSeconds(patch.duration, currentProgress.duration);
    const nextBuffered = sanitizeSeconds(patch.buffered, currentProgress.buffered);

    if (patch.position !== undefined) {
      anchorPosSec = nextPosition;
      anchorPerfMs = nowPerfMs();
    }

    if (
      !hasSignificantDelta(nextPosition, currentProgress.position) &&
      !hasSignificantDelta(nextDuration, currentProgress.duration) &&
      !hasSignificantDelta(nextBuffered, currentProgress.buffered)
    ) {
      return;
    }

    currentProgress = {
      position: nextPosition,
      duration: nextDuration,
      buffered: nextBuffered,
    };
    notifyProgressListeners();
  },

  reset(): void {
    isInterpolating = false;
    allowInterpolationInActEnv = false;
    anchorPosSec = 0;
    anchorPerfMs = nowPerfMs();
    stopRafInterpolation();
    if (
      currentProgress.position === 0 &&
      currentProgress.duration === 0 &&
      currentProgress.buffered === 0
    ) {
      return;
    }
    currentProgress = INITIAL_PROGRESS;
    notifyProgressListeners();
  },
};

export function usePlaybackProgress(): PlaybackProgressSnapshot {
  return useSyncExternalStore(
    playbackProgressStore.subscribe,
    playbackProgressStore.getSnapshot,
    playbackProgressStore.getSnapshot,
  );
}

export function usePlaybackProgressSelector<T>(
  selector: (snapshot: PlaybackProgressSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const cacheRef = useRef<{ snapshot: PlaybackProgressSnapshot; value: T } | null>(null);
  return useSyncExternalStore(
    playbackProgressStore.subscribe,
    () => {
      const snapshot = playbackProgressStore.getSnapshot();
      const cached = cacheRef.current;
      if (cached && cached.snapshot === snapshot) {
        return cached.value;
      }
      const nextValue = selector(snapshot);
      if (cached && isEqual(cached.value, nextValue)) {
        cacheRef.current = { snapshot, value: cached.value };
        return cached.value;
      }
      cacheRef.current = { snapshot, value: nextValue };
      return nextValue;
    },
    () => selector(playbackProgressStore.getSnapshot()),
  );
}

export function usePlaybackPosition(quantizeSeconds?: number): number {
  return usePlaybackProgressSelector((snapshot) => {
    if (!quantizeSeconds || quantizeSeconds <= 0) {
      return snapshot.position;
    }
    return Math.floor(snapshot.position / quantizeSeconds) * quantizeSeconds;
  });
}

const EMPTY_DISCRETE_PLAYER: DiscretePlayerSnapshot = {
  track: null,
  phase: 'idle',
  playing: false,
  error: null,
};

let discretePlayerCache: DiscretePlayerSnapshot = EMPTY_DISCRETE_PLAYER;

export function getDiscretePlayerSnapshot(): DiscretePlayerSnapshot {
  if (typeof player?.getSnapshot !== 'function') {
    return EMPTY_DISCRETE_PLAYER;
  }
  const raw = player.getSnapshot();
  if (
    discretePlayerCache.track === raw.track &&
    discretePlayerCache.phase === raw.phase &&
    discretePlayerCache.playing === raw.playing &&
    discretePlayerCache.error === raw.error
  ) {
    return discretePlayerCache;
  }
  discretePlayerCache = {
    track: raw.track as PlaybackTrack | null,
    phase: raw.phase,
    playing: raw.playing,
    error: raw.error,
  };
  return discretePlayerCache;
}

const noopSubscribe = () => () => {};

export function subscribeDiscretePlayerState(listener: () => void): () => void {
  if (typeof player?.subscribe !== 'function') {
    return noopSubscribe();
  }
  let prev = getDiscretePlayerSnapshot();
  return player.subscribe(() => {
    const next = getDiscretePlayerSnapshot();
    if (!Object.is(prev, next)) {
      prev = next;
      listener();
    }
  });
}

/**
 * Subscribe only to discrete player transitions (track, phase, playing, error),
 * isolating App.tsx and structural shells from 60fps timeupdate progress ticks.
 */
export function useDiscretePlayerState(): DiscretePlayerSnapshot {
  return useSyncExternalStore(
    subscribeDiscretePlayerState,
    getDiscretePlayerSnapshot,
    getDiscretePlayerSnapshot,
  );
}
