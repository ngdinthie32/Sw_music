/// <reference types="vite/client" />

import {bundledIncompetechStream, jamendoStreamUrl, type Track, type EndReason, type PlaybackContext, type PlaybackContextType} from '@swmusic/contracts';
import type {LyricLine} from '../lyrics/sampleLyrics';
import {capture, flush, getTrackingRevision, getUserGroup, isTrackingEnabled, type CaptureContext} from '../analytics/client';
import {getOpenCatalogTrack} from '../data/openCatalog';
export type {PlaybackContext, PlaybackContextType};

type PlaybackTrack = Track & {localFile?: File; lyricLines?: LyricLine[]; analyticsTrackId?: string};
const legacyLocalIds = new WeakMap<File, string>();

function captureContextFor(track: PlaybackTrack): CaptureContext | undefined {
  if (!isTrackingEnabled() || !Number.isFinite(track.duration_ms) || track.duration_ms <= 0 || track.duration_ms > 86_400_000) return;
  const environment = import.meta.env.MODE === 'production' ? 'production' : 'dev';
  const common = {environment, isSynthetic: false, userId: null, userGroup: getUserGroup(), trackingRevision: getTrackingRevision()} as const;
  if (track.localFile) {
    if (environment !== 'dev') return;
    let providerTrackId = track.analyticsTrackId ?? legacyLocalIds.get(track.localFile);
    if (!providerTrackId) {
      providerTrackId = crypto.randomUUID();
      legacyLocalIds.set(track.localFile, providerTrackId);
    }
    return {...common, provider: 'local', providerTrackId};
  }
  if (track.analytics_allowed !== true) return;
  if (track.provider === 'audius') return {...common, provider: 'audius', providerTrackId: track.id};
  if (track.provider === 'jamendo') return {...common, provider: 'jamendo', providerTrackId: track.id.replace(/^jamendo:/, '')};
  if (track.provider === 'incompetech') {
    const isrc = track.id.replace(/^incompetech:/, '');
    const stream = bundledIncompetechStream(isrc);
    if (stream && stream === track.stream_url) return {...common, provider: 'incompetech', providerTrackId: isrc};
  }
}

type State = {
  track: PlaybackTrack | null;
  phase: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  playing: boolean;
  position: number;
  duration: number;
  error: string | null;
};

export class PlayerEngine {
  private audio: HTMLAudioElement | null = null;
  private currentVolume: number = (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const storedMuted = localStorage.getItem('swmusic.muted') === 'true';
        if (storedMuted) return 0;
        const storedVol = localStorage.getItem('swmusic.volume');
        if (storedVol !== null) {
          const v = parseFloat(storedVol);
          if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
        }
      }
    } catch {}
    return 1;
  })();
  private listeners = new Set<() => void>();
  private cleanup: (() => void) | null = null;
  private snapshot: State = {track: null, phase: 'idle', playing: false, position: 0, duration: 0, error: null};
  private finish: ((reason: EndReason) => void) | null = null;
  private startPlayback: (() => Promise<void>) | null = null;
  private playbackRequest = 0;
  private loadRequestId = 0;
  private nextHandler: (() => void) | null = null;
  private prevHandler: (() => void) | null = null;
  private playHandler: (() => void) | null = null;
  private endedHandler: (() => void) | null = null;
  private trackResolver: ((track: PlaybackTrack) => PlaybackTrack | null) | null = null;
  private currentContext: PlaybackContext = { context_type: 'home_shelf' };

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = () => this.snapshot;
  getContext = () => this.currentContext;

  private update(patch: Partial<State>) {
    this.snapshot = {...this.snapshot, ...patch};
    if (patch.playing !== undefined) {
      this.updatePlaybackState(patch.playing);
    }
    this.listeners.forEach((fn) => fn());
  }

  public setTransportHandlers(next?: () => void, prev?: () => void, play?: () => void, ended?: () => void) {
    this.nextHandler = next ?? null;
    this.prevHandler = prev ?? null;
    this.playHandler = play ?? null;
    this.endedHandler = ended ?? null;
  }

  public setTrackResolver(resolver: ((track: PlaybackTrack) => PlaybackTrack | null) | null) {
    this.trackResolver = resolver;
  }

  private consecutiveSkips = 0;
  private lastSkipTime = 0;

  private triggerNext() {
    const now = Date.now();
    if (now - this.lastSkipTime < 1800) {
      this.consecutiveSkips++;
    } else {
      this.consecutiveSkips = 0;
    }
    this.lastSkipTime = now;

    if (this.consecutiveSkips >= 3) {
      console.warn('[PlayerEngine] Halting auto-skip cascade: too many rapid transitions');
      this.pause();
      this.update({phase: 'paused', playing: false, error: 'Đã dừng tự động bỏ qua do nhiều bài hát liên tiếp không khả dụng.'});
      return;
    }

    (this.endedHandler ?? this.nextHandler)?.();
  }

  private updateMediaSession(track: Track | null) {
    const session = typeof navigator === 'undefined' ? undefined : navigator.mediaSession;
    if (!session) return;

    try {
      if (!track) {
        session.metadata = null;
        session.playbackState = 'none';
      } else if (typeof MediaMetadata !== 'undefined') {
        session.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album ?? 'SW Music',
          artwork: track.artwork_url ? [{src: track.artwork_url}] : []
        });
      }
    } catch { /* Browser-specific metadata errors cannot interrupt audio playback. */ }

    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => {
        if (this.snapshot.playing || this.snapshot.phase === 'loading') return;
        if (this.playHandler) this.playHandler();
        else void this.toggle();
      }],
      ['pause', this.pause],
      ['nexttrack', () => this.nextHandler?.()],
      ['previoustrack', () => this.prevHandler?.()],
      ['seekto', (details) => {
        if (details.seekTime !== undefined) this.seek(details.seekTime);
      }],
    ];
    for (const [action, handler] of actions) {
      try {
        session.setActionHandler(action, track ? handler : null);
      } catch { /* Some browsers support only a subset of media actions. */ }
    }
  }

  private updatePlaybackState(playing: boolean) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    } catch {}
  }

  private getAudio(): HTMLAudioElement {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.volume = this.currentVolume;
    }
    return this.audio;
  }

  async load(
    track: PlaybackTrack,
    contextOrReason?: PlaybackContext | EndReason,
    explicitReason?: EndReason
  ) {
    let context: PlaybackContext = this.currentContext ?? { context_type: 'home_shelf' };
    let reason: EndReason = 'track_switched';

    if (typeof contextOrReason === 'string') {
      reason = contextOrReason;
    } else if (contextOrReason && typeof contextOrReason === 'object') {
      context = contextOrReason;
      this.currentContext = context;
      if (explicitReason) {
        reason = explicitReason;
      }
    } else if (explicitReason) {
      reason = explicitReason;
    }

    this.finish?.(reason);
    this.cleanup?.();
    const currentLoadId = ++this.loadRequestId;

    if (!track.localFile && track.id.startsWith('local:') && this.trackResolver) {
      const resolved = this.trackResolver(track);
      if (resolved?.localFile) track = resolved;
    }

    // Singleton audio instance: avoids NotAllowedError on mobile when auto-transitioning
    const audio = this.getAudio();
    const localUrl = track.localFile && track.streamable && track.provider !== 'youtube' ? URL.createObjectURL(track.localFile) : null;
    let source = localUrl;
    if (!track.localFile && track.streamable && track.provider === 'jamendo') {
      source = jamendoStreamUrl(track.stream_url);
    } else if (!track.localFile && track.streamable && track.provider === 'audius') {
      const audiusStream = `https://api.audius.co/v1/tracks/${encodeURIComponent(track.id)}/stream`;
      if (track.stream_url === audiusStream || track.stream_url?.startsWith(`${audiusStream}?`)) source = track.stream_url;
    } else if (!track.localFile && track.streamable && track.provider === 'incompetech') {
      const bundled = bundledIncompetechStream(track.id.replace(/^incompetech:/, ''));
      source = bundled ? (track.stream_url === bundled ? bundled : null) : getOpenCatalogTrack(track.id)?.stream_url ?? null;
    }

    if (!source) {
      this.cleanup = null;
      this.finish = null;
      this.startPlayback = null;
      this.seek = () => {};
      audio.removeAttribute('src');
      audio.load();
      const isLocal = track.id.startsWith('local:');
      const errorMsg = isLocal
        ? 'Tệp nhạc cục bộ chưa được cấp quyền hoặc không còn trên máy. Hãy chọn lại tệp.'
        : 'Bài này chưa có nguồn phát.';
      this.update({track, phase: 'error', playing: false, position: 0, duration: 0, error: errorMsg});
      this.updateMediaSession(null);
      return;
    }

    const captureContext = captureContextFor(track);
    const playId = crypto.randomUUID();
    let cumulative = 0,
      anchor: number | null = null,
      started = false,
      closed = false,
      seekFrom = 0;
    let resumeReason: 'user' | 'buffer' | 'seek' = 'user';

    const accumulate = () => {
      const now = performance.now();
      if (anchor !== null) cumulative += Math.max(0, now - anchor);
      anchor = null;
    };
    const progress = () => ({
      position_ms: Math.max(0, Math.round(audio.currentTime * 1000)) || 0,
      cumulative_playing_ms: Math.round(cumulative)
    });
    const emit = (type: Parameters<typeof capture>[0], payload: Record<string, unknown>) => {
      if (!closed && captureContext) capture(type, playId, captureContext, payload);
    };

    const onPlaying = () => {
      if (closed || audio.paused || this.snapshot.phase === 'error') return;
      accumulate();
      this.consecutiveSkips = 0;
      if (!started) {
        cumulative = 0;
        emit('play_started', progress());
        started = true;
      } else {
        emit('play_resumed', {...progress(), resume_reason: resumeReason});
      }
      anchor = performance.now();
      this.update({phase: 'playing', playing: true, error: null});
    };

    const onPause = () => {
      if (closed || !audio.paused) return;
      accumulate();
      if (this.snapshot.phase === 'error') return;
      resumeReason = 'user';
      if (started && !audio.ended) emit('play_paused', progress());
      this.update({phase: 'paused', playing: false});
    };

    const onWaiting = () => {
      if (closed) return;
      accumulate();
      if (!audio.seeking) resumeReason = 'buffer';
      if (!audio.paused && this.snapshot.playing) this.update({phase: 'buffering'});
    };

    const onSeeking = () => {
      if (closed) return;
      accumulate();
      resumeReason = 'seek';
    };

    const onSeeked = () => {
      if (closed) return;
      emit('seek_completed', {
        from_ms: seekFrom,
        to_ms: Math.round(audio.currentTime * 1000),
        cumulative_playing_ms: Math.round(cumulative)
      });
      if (!audio.paused && !audio.ended && audio.readyState >= 3) {
        anchor = performance.now();
        if (this.snapshot.phase === 'buffering') this.update({phase: 'playing'});
      }
    };

    const onTime = () => {
      if (!closed) this.update({position: audio.currentTime});
    };

    const onMetadata = () => {
      if (!closed && Number.isFinite(audio.duration) && audio.duration > 0) this.update({duration: audio.duration});
    };

    const finish = (endReason: EndReason) => {
      if (closed) return;
      accumulate();
      emit('play_ended', {...progress(), reason: endReason});
      closed = true;
      if (this.snapshot.phase !== 'error') this.update({phase: 'paused', playing: false});
      if (captureContext) void flush();
    };

    const onEnded = () => {
      if (closed || this.snapshot.phase === 'error') return;
      // Guard against audio instant-ending at 0s due to invalid media source
      if (audio.currentTime < 1 && (audio.duration > 5 || Number.isNaN(audio.duration))) {
        finish('stopped');
        this.update({phase: 'error', playing: false, error: 'Không phát được bài này. Hãy chọn bài khác.'});
        return;
      }
      finish('track_ended');
      this.triggerNext();
    };

    const onError = () => {
      if (closed || this.snapshot.phase === 'error') return;
      accumulate();
      const codes = ['unknown', 'aborted', 'network', 'decode', 'unsupported'] as const;
      emit('playback_error', {
        ...progress(),
        error_code: codes[audio.error?.code ?? 0] ?? 'unknown'
      });
      this.update({phase: 'error', playing: false, error: 'Không phát được bài này. Hãy thử lại hoặc chọn bài khác.'});
    };

    const handlers: Record<string, EventListener> = {
      playing: onPlaying,
      pause: onPause,
      waiting: onWaiting,
      seeking: onSeeking,
      seeked: onSeeked,
      timeupdate: onTime,
      loadedmetadata: onMetadata,
      durationchange: onMetadata,
      ended: onEnded,
      error: onError
    };

    for (const [event, handler] of Object.entries(handlers)) {
      audio.addEventListener(event, handler);
    }

    const timer = setInterval(() => {
      if (closed || anchor === null) return;
      accumulate();
      emit('play_heartbeat', {...progress(), player_state: 'playing'});
      anchor = performance.now();
    }, 20000);

    this.finish = finish;
    this.cleanup = () => {
      closed = true;
      this.startPlayback = null;
      clearInterval(timer);
      for (const [event, handler] of Object.entries(handlers)) {
        audio.removeEventListener(event, handler);
      }
      audio.pause();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };

    // Capture seek origin before assigning currentTime, not after browser seeking.
    this.seek = (seconds: number) => {
      if (!Number.isFinite(seconds)) return;
      seekFrom = Math.round(audio.currentTime * 1000);
      audio.currentTime = Math.max(0, Math.min(seconds, this.snapshot.duration));
      this.update({position: audio.currentTime});
    };

    this.update({track, phase: 'loading', playing: false, position: 0, duration: track.duration_ms / 1000, error: null});
    this.updateMediaSession(track);
    const requestedPayload: Record<string, unknown> = {
      context_type: context.context_type,
      track_duration_ms: track.duration_ms
    };
    if (context.context_id) {
      requestedPayload.context_id = context.context_id;
    }
    if (context.rank !== undefined) requestedPayload.rank = context.rank;
    emit('play_requested', requestedPayload);

    this.startPlayback = async () => {
      const request = ++this.playbackRequest;
      if (this.snapshot.phase !== 'loading') this.update({phase: 'loading', error: null});
      try {
        await audio.play();
      } catch (error) {
        if (closed || request !== this.playbackRequest || this.snapshot.phase === 'error') return;
        accumulate();
        const notAllowed = error instanceof DOMException && error.name === 'NotAllowedError';
        emit('playback_error', {...progress(), error_code: notAllowed ? 'not_allowed' : 'unknown'});
        this.update({phase: 'error', playing: false, error: notAllowed ? 'Nhấn Phát để tiếp tục nghe.' : 'Chưa phát được. Nhấn Phát để thử lại.'});
      }
    };
    audio.src = source;
    await this.startPlayback();
  }

  restoreTrack(track: PlaybackTrack, position = 0) {
    if (this.snapshot.track || this.snapshot.playing) return;
    this.update({
      track,
      phase: 'paused',
      playing: false,
      position,
      duration: track.duration_ms > 0 ? track.duration_ms / 1000 : 0,
      error: null
    });
    this.updateMediaSession(track);
  }

  toggle = async () => {
    if (!this.snapshot.track) return;
    if (this.snapshot.playing || this.snapshot.phase === 'loading') {
      this.pause();
    } else if (!this.startPlayback || this.audio?.ended || this.snapshot.phase === 'error') {
      const resumePos = this.snapshot.position;
      let targetTrack = this.snapshot.track;
      if (!targetTrack.localFile && targetTrack.id.startsWith('local:') && this.trackResolver) {
        const resolved = this.trackResolver(targetTrack);
        if (resolved?.localFile) targetTrack = resolved;
      }
      const expectedId = targetTrack.id;
      const expectedLoadId = this.loadRequestId + 1;
      await this.load(targetTrack, this.currentContext, 'track_switched');
      if (resumePos > 0 && expectedLoadId === this.loadRequestId && this.snapshot.track?.id === expectedId) {
        this.seek(resumePos);
      }
    } else {
      await this.startPlayback?.();
    }
  };

  seek = (_seconds: number) => {};

  pause = () => {
    this.playbackRequest++;
    if (this.snapshot.phase === 'loading') this.update({phase: 'paused', playing: false});
    this.audio?.pause();
  };

  clear = () => {
    this.finish?.('stopped');
    this.cleanup?.();
    this.finish = null;
    this.cleanup = null;
    this.startPlayback = null;
    this.seek = () => {};
    this.audio?.removeAttribute('src');
    this.audio?.load();
    this.update({track: null, phase: 'idle', playing: false, position: 0, duration: 0, error: null});
    this.updateMediaSession(null);
  };

  volume = (value: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1));
    this.currentVolume = clamped;
    if (this.audio) this.audio.volume = clamped;
  };
}

export const player = new PlayerEngine();
