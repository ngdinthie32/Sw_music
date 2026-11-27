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

const INITIAL_PROGRESS: PlaybackProgressSnapshot = {
  position: 0,
  duration: 0,
  buffered: 0,
};

let currentProgress: PlaybackProgressSnapshot = INITIAL_PROGRESS;
const progressListeners = new Set<() => void>();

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

export const playbackProgressStore = {
  getSnapshot(): PlaybackProgressSnapshot {
    return currentProgress;
  },

  subscribe(listener: () => void): () => void {
    progressListeners.add(listener);
    return () => {
      progressListeners.delete(listener);
    };
  },

  setProgress(patch: PlaybackProgressPatch): void {
    const nextPosition = sanitizeSeconds(patch.position, currentProgress.position);
    const nextDuration = sanitizeSeconds(patch.duration, currentProgress.duration);
    const nextBuffered = sanitizeSeconds(patch.buffered, currentProgress.buffered);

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
