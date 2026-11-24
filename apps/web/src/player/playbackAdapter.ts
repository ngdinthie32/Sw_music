// apps/web/src/player/playbackAdapter.ts
import type { Track, PlaybackContext } from '@swmusic/contracts';
import type { YouTubeSelection, YouTubeVideo } from './trackSources';

export type PlaybackSource = 'native' | 'youtube';
export type RepeatMode = 'off' | 'all' | 'one';

export interface PlaybackState {
  source: PlaybackSource;
  currentTrack: Track | null;
  playing: boolean;
  loading: boolean;
  ready: boolean;
  error: string | null;
  errorCode: number | null;
  repeat: RepeatMode;
  shuffle: boolean;
  continuous: boolean;
  queue: Track[];
  currentIndex: number;
  volume: number;
}

export interface PlaybackProgress {
  position: number;
  duration: number;
}

export interface PlaybackActions {
  playTrack: (track: Track, context?: PlaybackContext, queue?: Track[]) => void;
  playYouTube: (selection: YouTubeSelection) => void;
  togglePlay: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleContinuous: () => void;
  playNextInQueue: (track: Track, context?: PlaybackContext) => void;
  appendToQueue: (track: Track, context?: PlaybackContext) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
  closePlayer: () => void;
}
