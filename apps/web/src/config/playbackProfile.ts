import { useSyncExternalStore } from 'react';

export interface PlaybackProfile {
  readonly id: 'public-3a' | 'personal-3p1';
  readonly requireAuthForPlayback: boolean;
  readonly youtubeAudioOnly: boolean;
  readonly enableMvAutoSkip: boolean;
  readonly allowGuestOnlineSearch: boolean;
}

/**
 * Neutral playback profile configuration.
 * Public compliant repository (`Sw_music` — Mode 3A) renders the official YouTube video
 * viewport (>= 200x200px), allows guest browsing/playback, and keeps MV auto-skip off.
 */
export const PLAYBACK_PROFILE: PlaybackProfile = {
  id: 'public-3a',
  requireAuthForPlayback: false,
  youtubeAudioOnly: false,
  enableMvAutoSkip: false,
  allowGuestOnlineSearch: true,
};

let testProfileOverride: PlaybackProfile | null = null;
const profileListeners = new Set<() => void>();

export function getPlaybackProfile(): PlaybackProfile {
  return testProfileOverride ?? PLAYBACK_PROFILE;
}

function subscribePlaybackProfile(listener: () => void): () => void {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

export function usePlaybackProfile(): PlaybackProfile {
  return useSyncExternalStore(subscribePlaybackProfile, getPlaybackProfile, getPlaybackProfile);
}

/**
 * In-memory override exclusively for automated profile tests (`public-3a` vs `personal-3p1`).
 */
export function __setPlaybackProfileForTest(override: Partial<PlaybackProfile> | null): void {
  testProfileOverride = override ? { ...PLAYBACK_PROFILE, ...override } : null;
  for (const listener of profileListeners) {
    listener();
  }
}
