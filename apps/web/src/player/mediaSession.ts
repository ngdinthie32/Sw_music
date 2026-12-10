import type { Track } from '@swmusic/contracts';

export interface MediaSessionSyncInput {
  track: Track | null;
  playing: boolean;
  position?: number;
  duration?: number;
  hasNext?: boolean;
  hasPrev?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSeekTo?: (seconds: number) => void;
}

const ACTION_NAMES = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as const;

function safeSetActionHandler(
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
) {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // Some browsers or test environments throw for unsupported MediaSession actions.
  }
}

export function syncMediaSession({
  track,
  playing,
  position = 0,
  duration = 0,
  hasNext = false,
  hasPrev = false,
  onPlay,
  onPause,
  onPrev,
  onNext,
  onSeekTo,
}: MediaSessionSyncInput): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
    return;
  }

  const session = navigator.mediaSession;
  session.playbackState = track ? (playing ? 'playing' : 'paused') : 'none';

  if (track && typeof MediaMetadata !== 'undefined') {
    const artworkUrl = track.artwork_url?.trim();
    const artwork: MediaImage[] = artworkUrl
      ? [{ src: artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
      : [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }];
    try {
      session.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'SW Music',
        album: track.album || (track.provider === 'youtube' ? 'YouTube' : 'SW Music'),
        artwork,
      });
    } catch {
      // Ignore MediaMetadata construction errors in non-standard environments.
    }
  } else if (!track) {
    try {
      session.metadata = null;
    } catch {
      // Ignore
    }
  }

  if (!track) {
    for (const action of ACTION_NAMES) {
      safeSetActionHandler(session, action, null);
    }
    return;
  }

  safeSetActionHandler(session, 'play', () => onPlay());
  safeSetActionHandler(session, 'pause', () => onPause());
  safeSetActionHandler(session, 'previoustrack', hasPrev && onPrev ? () => onPrev() : null);
  safeSetActionHandler(session, 'nexttrack', hasNext && onNext ? () => onNext() : null);
  safeSetActionHandler(
    session,
    'seekto',
    onSeekTo && duration > 0
      ? (details) => {
          if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
            onSeekTo(Math.max(0, Math.min(duration, details.seekTime)));
          }
        }
      : null,
  );

  if (typeof session.setPositionState === 'function' && Number.isFinite(duration) && duration > 0) {
    try {
      session.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(duration, Number.isFinite(position) ? position : 0)),
      });
    } catch {
      // Ignore invalid position state errors.
    }
  }
}

export function clearMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
    return;
  }
  const session = navigator.mediaSession;
  session.playbackState = 'none';
  try {
    session.metadata = null;
  } catch {
    // Ignore
  }
  for (const action of ACTION_NAMES) {
    safeSetActionHandler(session, action, null);
  }
}
