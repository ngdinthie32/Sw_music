import { bundledIncompetechStream, type Track } from '@swmusic/contracts';
import type { LyricLine } from '../lyrics/sampleLyrics';
import { audioRadioPool } from './audioRadio';
import { resolveLocalTrackDisplay, type LocalTrack } from './localLibrary';
import { extractYouTubeId } from './trackSources';

export const KARAOKE_WORKLET_URL = '/worklets/karaoke-pitch-processor.js';
export const KARAOKE_PROCESSOR_NAME = 'sw-karaoke-pitch-processor';

export const MIN_KARAOKE_SEMITONES = -6;
export const MAX_KARAOKE_SEMITONES = 6;
export const MIN_KARAOKE_LRC_OFFSET_SEC = -2.0;
export const MAX_KARAOKE_LRC_OFFSET_SEC = 2.0;

export const CORS_FALLBACK_STATUS_MESSAGE = 'Nguồn ngoài chưa cấp CORS — đang phát nguyên tone';
export const WORKLET_UNAVAILABLE_STATUS_MESSAGE =
  'Trình duyệt chưa hỗ trợ AudioWorklet — đang phát nguyên tone';

export type KaraokeTrackInput = Track & {
  localFile?: File;
  lyricLines?: LyricLine[];
};

export type KaraokeSourceKind =
  | 'local'
  | 'incompetech'
  | 'jamendo'
  | 'audius'
  | 'youtube'
  | 'external'
  | 'none';

export type KaraokeOriginPolicy =
  | 'blob'
  | 'same-origin'
  | 'cors-failsoft'
  | 'youtube-iframe'
  | 'none';

export type KaraokeEngineMode =
  | 'pitch-worklet'
  | 'cors-failsoft'
  | 'video-karaoke'
  | 'unsupported';

export interface KaraokePitchCapability {
  sourceKind: KaraokeSourceKind;
  mode: KaraokeEngineMode;
  originPolicy: KaraokeOriginPolicy;
  canPitchShift: boolean;
  guaranteedPitchShift: boolean;
  requiresCorsProbe: boolean;
  failSoftNativePlayback: boolean;
  redirectToVideoKaraoke: boolean;
  resolvedStreamUrl: string | null;
  analytics_allowed: boolean;
  streamable: boolean;
  reason: string;
}

export type KaraokeDspStatus =
  | 'idle'
  | 'worklet-active'
  | 'bypass-native'
  | 'cors-fallback'
  | 'worklet-unavailable'
  | 'youtube-redirect'
  | 'error';

export interface KaraokeEngineSnapshot {
  track: KaraokeTrackInput | null;
  capability: KaraokePitchCapability | null;
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  semitones: number;
  pitchRatio: number;
  vocalCut: number;
  dspStatus: KaraokeDspStatus;
  statusMessage: string | null;
  error: string | null;
}

/**
 * All 12 bundled Incompetech tracks served 100% same-origin from `/music/incompetech/*.mp3`.
 */
export const BUNDLED_KARAOKE_INCOMPETECH_TRACKS: readonly Track[] = audioRadioPool([]);

export function clampSemitones(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(MIN_KARAOKE_SEMITONES, Math.min(MAX_KARAOKE_SEMITONES, value));
  return Object.is(clamped, -0) ? 0 : clamped;
}

export function semitonesToPitchRatio(semitones: number): number {
  return Math.pow(2, clampSemitones(semitones) / 12);
}

export function clampVocalCut(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(1, value));
  return Object.is(clamped, -0) ? 0 : clamped;
}

export function clampLrcOffset(offsetSec: number): number {
  if (!Number.isFinite(offsetSec)) return 0;
  const rounded = Math.round(offsetSec * 10) / 10;
  const clamped = Math.max(MIN_KARAOKE_LRC_OFFSET_SEC, Math.min(MAX_KARAOKE_LRC_OFFSET_SEC, rounded));
  return Object.is(clamped, -0) ? 0 : clamped;
}

export function normalizeKaraokeSearchQuery(rawQuery: string): string {
  const trimmed = rawQuery.trim().replace(/\s{2,}/g, ' ');
  if (!trimmed) return '';
  if (/\bkaraoke\b/i.test(trimmed)) return trimmed;
  return `${trimmed} karaoke beat`;
}

function extractIncompetechIsrc(track: KaraokeTrackInput): string | null {
  if (track.id.startsWith('incompetech:')) {
    const candidate = track.id.slice('incompetech:'.length).trim();
    if (/^USUAN\d{7}$/.test(candidate)) return candidate;
  }
  const streamMatch = track.stream_url?.match(/\/music\/incompetech\/(USUAN\d{7})\.mp3/i);
  if (streamMatch?.[1]) return streamMatch[1].toUpperCase();
  const sourceMatch = track.source_url?.match(/[?&]isrc=(USUAN\d{7})\b/i);
  if (sourceMatch?.[1]) return sourceMatch[1].toUpperCase();
  return null;
}

function isSameOriginStreamUrl(streamUrl: string): boolean {
  if (!streamUrl) return false;
  if (streamUrl.startsWith('/') && !streamUrl.startsWith('//')) return true;
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      const parsed = new URL(streamUrl, window.location.origin);
      return parsed.origin === window.location.origin;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Classifies a track's pitch-shifting & CORS policy without touching the main PlayerEngine.
 */
export function getKaraokePitchCapability(
  track: KaraokeTrackInput | LocalTrack | null | undefined,
): KaraokePitchCapability {
  if (!track) {
    return {
      sourceKind: 'none',
      mode: 'unsupported',
      originPolicy: 'none',
      canPitchShift: false,
      guaranteedPitchShift: false,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: false,
      resolvedStreamUrl: null,
      analytics_allowed: false,
      streamable: false,
      reason: 'Chưa chọn bản nhạc.',
    };
  }

  const isYouTube =
    track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.source_url && extractYouTubeId(track.source_url));

  if (isYouTube) {
    return {
      sourceKind: 'youtube',
      mode: 'video-karaoke',
      originPolicy: 'youtube-iframe',
      canPitchShift: false,
      guaranteedPitchShift: false,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: true,
      resolvedStreamUrl: null,
      analytics_allowed: false,
      streamable: false,
      reason: 'Nguồn YouTube sử dụng Chế độ Video Karaoke công khai.',
    };
  }

  const hasLocalFile = Boolean('localFile' in track && track.localFile instanceof Blob && track.localFile.size >= 0);
  const isBlobStream = Boolean(track.stream_url && track.stream_url.startsWith('blob:'));
  const isLocalTrack = track.provider === 'local' || track.id.startsWith('local:') || hasLocalFile || isBlobStream;

  if (isLocalTrack) {
    return {
      sourceKind: 'local',
      mode: 'pitch-worklet',
      originPolicy: 'blob',
      canPitchShift: true,
      guaranteedPitchShift: true,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: false,
      resolvedStreamUrl: isBlobStream ? (track.stream_url ?? null) : null,
      analytics_allowed: track.analytics_allowed ?? false,
      streamable: true,
      reason: 'Tệp cục bộ (blob:) hỗ trợ chỉnh tone thời gian thực 100%.',
    };
  }

  const isrc = extractIncompetechIsrc(track);
  const bundledUrl = isrc ? bundledIncompetechStream(isrc) : undefined;
  const isIncompetech = track.provider === 'incompetech' || track.id.startsWith('incompetech:') || Boolean(isrc);

  if (isIncompetech && (bundledUrl || (track.stream_url && isSameOriginStreamUrl(track.stream_url)))) {
    const resolvedUrl = bundledUrl ?? track.stream_url!;
    return {
      sourceKind: 'incompetech',
      mode: 'pitch-worklet',
      originPolicy: 'same-origin',
      canPitchShift: true,
      guaranteedPitchShift: true,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: false,
      resolvedStreamUrl: resolvedUrl,
      analytics_allowed: false,
      streamable: true,
      reason: 'Bản thu Incompetech đóng gói nội bộ (same-origin) hỗ trợ chỉnh tone 100%.',
    };
  }

  const rawStreamUrl = typeof track.stream_url === 'string' && track.stream_url.trim() ? track.stream_url.trim() : null;
  const externalKind: KaraokeSourceKind =
    track.provider === 'jamendo' || track.id.startsWith('jamendo:')
      ? 'jamendo'
      : track.provider === 'audius' || track.id.startsWith('audius:')
        ? 'audius'
        : isIncompetech
          ? 'incompetech'
          : 'external';

  if (!rawStreamUrl) {
    return {
      sourceKind: externalKind,
      mode: 'unsupported',
      originPolicy: 'none',
      canPitchShift: false,
      guaranteedPitchShift: false,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: false,
      resolvedStreamUrl: null,
      analytics_allowed: track.analytics_allowed ?? false,
      streamable: false,
      reason: 'Bản nhạc không có luồng âm thanh trực tiếp.',
    };
  }

  if (isSameOriginStreamUrl(rawStreamUrl)) {
    return {
      sourceKind: externalKind,
      mode: 'pitch-worklet',
      originPolicy: 'same-origin',
      canPitchShift: true,
      guaranteedPitchShift: true,
      requiresCorsProbe: false,
      failSoftNativePlayback: false,
      redirectToVideoKaraoke: false,
      resolvedStreamUrl: rawStreamUrl,
      analytics_allowed: track.analytics_allowed ?? false,
      streamable: true,
      reason: 'Nguồn same-origin hỗ trợ chỉnh tone thời gian thực 100%.',
    };
  }

  return {
    sourceKind: externalKind,
    mode: 'cors-failsoft',
    originPolicy: 'cors-failsoft',
    canPitchShift: true,
    guaranteedPitchShift: false,
    requiresCorsProbe: true,
    failSoftNativePlayback: true,
    redirectToVideoKaraoke: false,
    resolvedStreamUrl: rawStreamUrl,
    analytics_allowed: track.analytics_allowed ?? false,
    streamable: true,
    reason: 'Nguồn ngoài thử nạp qua CORS; tự động fail-soft về nguyên tone nếu máy chủ chặn CORS.',
  };
}

export interface KaraokeAudioEngineOptions {
  onBeforePlay?: () => void;
  onRedirectYouTube?: (track: KaraokeTrackInput) => void;
  initialVolume?: number;
  createAudioElement?: () => HTMLAudioElement;
  createAudioContext?: () => AudioContext | null;
}

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext
    || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class KaraokeAudioEngine {
  private readonly listeners = new Set<() => void>();
  private readonly onBeforePlay?: () => void;
  private readonly onRedirectYouTube?: (track: KaraokeTrackInput) => void;
  private readonly createAudioElement: () => HTMLAudioElement;
  private readonly createAudioContext: () => AudioContext | null;

  private audio: HTMLAudioElement | null = null;
  private detachAudioListeners: (() => void) | null = null;
  private audioContext: AudioContext | null = null;
  private workletLoaded = false;
  private workletLoadPromise: Promise<boolean> | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private gainNode: GainNode | null = null;
  private ownedObjectUrl: string | null = null;
  private activeStreamUrl: string | null = null;
  private activeBindOptions: {
    allowCorsFailSoft: boolean;
    streamUrl: string;
    resumeTime?: number;
    autoPlayOnFallback?: boolean;
  } | null = null;
  private graphAttemptedSeq = 0;
  private loadSeq = 0;
  private destroyed = false;

  private snapshot: KaraokeEngineSnapshot;

  constructor(options: KaraokeAudioEngineOptions = {}) {
    this.onBeforePlay = options.onBeforePlay;
    this.onRedirectYouTube = options.onRedirectYouTube;
    this.createAudioElement = options.createAudioElement ?? (() => new Audio());
    this.createAudioContext = options.createAudioContext ?? defaultCreateAudioContext;

    const initialVol =
      typeof options.initialVolume === 'number' && Number.isFinite(options.initialVolume)
        ? Math.max(0, Math.min(1, options.initialVolume))
        : 1;

    this.snapshot = {
      track: null,
      capability: null,
      playing: false,
      loading: false,
      currentTime: 0,
      duration: 0,
      volume: initialVol,
      muted: initialVol === 0,
      semitones: 0,
      pitchRatio: 1,
      vocalCut: 0,
      dspStatus: 'idle',
      statusMessage: null,
      error: null,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): KaraokeEngineSnapshot => this.snapshot;

  private updateSnapshot(patch: Partial<KaraokeEngineSnapshot>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof KaraokeEngineSnapshot>) {
      if (!Object.is(this.snapshot[key], patch[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private revokeOwnedObjectUrl(): void {
    if (!this.ownedObjectUrl) return;
    const url = this.ownedObjectUrl;
    this.ownedObjectUrl = null;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke failure in test environments
    }
  }

  private teardownAudioElement(): void {
    this.detachAudioListeners?.();
    this.detachAudioListeners = null;
    this.activeBindOptions = null;

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.sourceNode = null;
    }

    if (this.audio) {
      const el = this.audio;
      this.audio = null;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // Ignore media teardown errors in happy-dom
      }
    }
  }

  private async ensureWorkletGraph(): Promise<boolean> {
    if (this.destroyed) return false;
    if (!this.audioContext) {
      const ctx = this.createAudioContext();
      if (!ctx) return false;
      this.audioContext = ctx;
      this.workletLoaded = false;
      this.workletLoadPromise = null;
    }

    const ctx = this.audioContext;
    if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function' || typeof AudioWorkletNode === 'undefined') {
      return false;
    }

    if (!this.workletLoaded) {
      this.workletLoadPromise ??= ctx.audioWorklet
        .addModule(KARAOKE_WORKLET_URL)
        .then(() => {
          this.workletLoaded = true;
          return true;
        })
        .catch(() => {
          this.workletLoadPromise = null;
          return false;
        });
      const ok = await this.workletLoadPromise;
      if (!ok || this.destroyed) return false;
    }

    if (!this.gainNode) {
      try {
        this.gainNode = ctx.createGain();
        this.gainNode.gain.value = this.snapshot.muted ? 0 : this.snapshot.volume;
        this.gainNode.connect(ctx.destination);
      } catch {
        return false;
      }
    }

    if (!this.workletNode) {
      try {
        this.workletNode = new AudioWorkletNode(ctx, KARAOKE_PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this.workletNode.connect(this.gainNode);
      } catch {
        this.workletNode = null;
        return false;
      }
    }

    this.syncWorkletParams(true);
    return true;
  }

  private syncWorkletParams(resetBuffer = false): void {
    const node = this.workletNode;
    if (!node) return;
    const semitones = this.snapshot.semitones;
    const vocalCut = this.snapshot.vocalCut;
    const isNeutral = Math.abs(semitones) < 1e-4 && vocalCut < 1e-4;

    try {
      const semiParam = node.parameters?.get('semitones');
      const vocalParam = node.parameters?.get('vocalCut');
      const bypassParam = node.parameters?.get('bypass');
      const now = this.audioContext?.currentTime ?? 0;
      semiParam?.setValueAtTime?.(semitones, now);
      vocalParam?.setValueAtTime?.(vocalCut, now);
      bypassParam?.setValueAtTime?.(isNeutral ? 1 : 0, now);
    } catch {
      // Parameters optional in mocked nodes
    }

    try {
      if (resetBuffer) {
        node.port.postMessage({ type: 'reset' });
      }
      node.port.postMessage({
        type: 'set-params',
        semitones,
        vocalCut,
        bypass: isNeutral,
      });
    } catch {
      // Ignore message port errors on teardown
    }

    if (this.snapshot.dspStatus === 'worklet-active' || this.snapshot.dspStatus === 'bypass-native') {
      this.updateSnapshot({
        dspStatus: isNeutral ? 'bypass-native' : 'worklet-active',
      });
    }
  }

  private computeActiveDspStatus(): KaraokeDspStatus {
    const isNeutral = Math.abs(this.snapshot.semitones) < 1e-4 && this.snapshot.vocalCut < 1e-4;
    return isNeutral ? 'bypass-native' : 'worklet-active';
  }

  private bindAudioElement(
    el: HTMLAudioElement,
    seq: number,
    options: { allowCorsFailSoft: boolean; streamUrl: string; resumeTime?: number; autoPlayOnFallback?: boolean },
  ): void {
    const onLoadedMetadata = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.snapshot.duration;
      this.updateSnapshot({ duration: dur, loading: false });
    };

    const onTimeUpdate = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      const pos = Number.isFinite(el.currentTime) && el.currentTime >= 0 ? el.currentTime : 0;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.snapshot.duration;
      this.updateSnapshot({ currentTime: pos, duration: dur });
    };

    const onPlay = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      this.updateSnapshot({ playing: true, loading: false, error: null });
    };

    const onPause = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      this.updateSnapshot({ playing: false });
    };

    const onEnded = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      this.updateSnapshot({ playing: false, currentTime: 0 });
    };

    const onCanPlay = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      this.updateSnapshot({ loading: false });
    };

    const onError = () => {
      if (seq !== this.loadSeq || this.destroyed) return;
      if (options.allowCorsFailSoft) {
        this.activateCorsNativeFallback(seq, options.streamUrl, options.resumeTime ?? 0, Boolean(options.autoPlayOnFallback));
        return;
      }
      this.updateSnapshot({
        playing: false,
        loading: false,
        dspStatus: 'error',
        error: 'Không thể tải hoặc giải mã bản nhạc này.',
      });
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('durationchange', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('error', onError);

    this.detachAudioListeners = () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('durationchange', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('error', onError);
    };
  }

  private activateCorsNativeFallback(
    seq: number,
    streamUrl: string,
    resumeTime: number,
    shouldPlay: boolean,
  ): void {
    if (seq !== this.loadSeq || this.destroyed) return;
    this.teardownAudioElement();

    const fallbackEl = this.createAudioElement();
    fallbackEl.preload = 'auto';
    // Deliberately omit crossOrigin so non-CORS external streams play cleanly at original pitch
    fallbackEl.removeAttribute?.('crossorigin');
    fallbackEl.volume = this.snapshot.muted ? 0 : this.snapshot.volume;
    fallbackEl.muted = this.snapshot.muted;
    this.audio = fallbackEl;

    const fallbackBindOptions = {
      allowCorsFailSoft: false,
      streamUrl,
    };
    this.activeBindOptions = fallbackBindOptions;
    this.bindAudioElement(fallbackEl, seq, fallbackBindOptions);

    fallbackEl.src = streamUrl;
    if (resumeTime > 0) {
      try {
        fallbackEl.currentTime = resumeTime;
      } catch {
        // Ignore pre-metadata seek error
      }
    }

    this.updateSnapshot({
      dspStatus: 'cors-fallback',
      statusMessage: CORS_FALLBACK_STATUS_MESSAGE,
      error: null,
      loading: false,
    });

    if (shouldPlay) {
      this.onBeforePlay?.();
      try {
        const playPromise = fallbackEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          void playPromise.catch(() => {
            if (seq === this.loadSeq && !this.destroyed) {
              this.updateSnapshot({ playing: false });
            }
          });
        }
      } catch {
        this.updateSnapshot({ playing: false });
      }
    }
  }

  private hasBrowserUserActivation(): boolean {
    if (typeof navigator === 'undefined') return false;
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    return Boolean(activation?.hasBeenActive);
  }

  private async wireWorkletForElement(
    el: HTMLAudioElement,
    seq: number,
    capability: KaraokePitchCapability,
  ): Promise<void> {
    this.graphAttemptedSeq = seq;
    const workletReady = await this.ensureWorkletGraph();
    if (
      seq !== this.loadSeq
      || this.destroyed
      || this.audio !== el
      || this.snapshot.dspStatus === 'cors-fallback'
    ) {
      return;
    }

    let wiredToWorklet = false;
    if (workletReady && this.audioContext && this.workletNode) {
      try {
        if (!this.sourceNode) {
          this.sourceNode = this.audioContext.createMediaElementSource(el);
          this.sourceNode.connect(this.workletNode);
        }
        this.syncWorkletParams(true);
        // Element volume stays 1.0 when GainNode controls output level
        el.volume = 1;
        el.muted = false;
        if (this.gainNode) {
          this.gainNode.gain.value = this.snapshot.muted ? 0 : this.snapshot.volume;
        }
        wiredToWorklet = true;
      } catch {
        this.sourceNode = null;
        wiredToWorklet = false;
      }
    }

    if (!wiredToWorklet) {
      if (capability.requiresCorsProbe && !el.src) {
        // Without Web Audio graph, drop crossOrigin restriction so stream never fails needlessly
        el.removeAttribute?.('crossorigin');
      }
      el.volume = this.snapshot.muted ? 0 : this.snapshot.volume;
      el.muted = this.snapshot.muted;
    }

    if (this.activeBindOptions) {
      this.activeBindOptions.allowCorsFailSoft =
        capability.requiresCorsProbe && (wiredToWorklet || Boolean(el.crossOrigin));
    }

    this.updateSnapshot({
      dspStatus: wiredToWorklet ? this.computeActiveDspStatus() : 'worklet-unavailable',
      statusMessage: wiredToWorklet ? null : WORKLET_UNAVAILABLE_STATUS_MESSAGE,
    });
  }

  async loadTrack(
    track: KaraokeTrackInput,
    options?: { autoplay?: boolean },
  ): Promise<KaraokePitchCapability> {
    const seq = ++this.loadSeq;
    this.teardownAudioElement();
    this.revokeOwnedObjectUrl();

    const capability = getKaraokePitchCapability(track);
    const knownDurationSec =
      typeof track.duration_ms === 'number' && track.duration_ms > 0 ? track.duration_ms / 1000 : 0;

    if (capability.redirectToVideoKaraoke) {
      this.activeStreamUrl = null;
      this.updateSnapshot({
        track,
        capability,
        playing: false,
        loading: false,
        currentTime: 0,
        duration: knownDurationSec,
        dspStatus: 'youtube-redirect',
        statusMessage: capability.reason,
        error: null,
      });
      this.onRedirectYouTube?.(track);
      return capability;
    }

    let streamUrl = capability.resolvedStreamUrl;
    if (!streamUrl && track.localFile instanceof Blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        streamUrl = URL.createObjectURL(track.localFile);
        this.ownedObjectUrl = streamUrl;
      } catch {
        streamUrl = null;
      }
    }

    if (!streamUrl) {
      this.activeStreamUrl = null;
      this.updateSnapshot({
        track,
        capability,
        playing: false,
        loading: false,
        currentTime: 0,
        duration: knownDurationSec,
        dspStatus: 'error',
        statusMessage: null,
        error: 'Không tìm thấy nguồn âm thanh hợp lệ để nạp vào Phòng thu.',
      });
      return capability;
    }

    this.activeStreamUrl = streamUrl;
    this.updateSnapshot({
      track,
      capability,
      playing: false,
      loading: true,
      currentTime: 0,
      duration: knownDurationSec,
      statusMessage: null,
      error: null,
    });

    const el = this.createAudioElement();
    el.preload = 'auto';
    if (capability.requiresCorsProbe) {
      el.crossOrigin = 'anonymous';
    }
    el.volume = this.snapshot.muted ? 0 : this.snapshot.volume;
    el.muted = this.snapshot.muted;

    const bindOptions = {
      allowCorsFailSoft: capability.requiresCorsProbe,
      streamUrl,
      autoPlayOnFallback: Boolean(options?.autoplay),
    };
    this.audio = el;
    this.activeBindOptions = bindOptions;
    this.bindAudioElement(el, seq, bindOptions);

    const shouldInitWorkletNow =
      options?.autoplay === true || this.audioContext !== null || this.hasBrowserUserActivation();

    if (shouldInitWorkletNow) {
      await this.wireWorkletForElement(el, seq, capability);
      if (seq !== this.loadSeq || this.destroyed) return capability;
    }

    if (this.audio === el) {
      el.src = streamUrl;
      this.updateSnapshot({
        loading: false,
        ...(!shouldInitWorkletNow ? { dspStatus: 'idle', statusMessage: null } : {}),
      });
    }

    if (options?.autoplay) {
      await this.play();
    }

    return capability;
  }

  async loadLocalAudioFile(
    file: File,
    options?: { autoplay?: boolean; title?: string; artist?: string; lyricLines?: LyricLine[] },
  ): Promise<KaraokeTrackInput> {
    const rawBaseName = file.name.replace(/\.(mp3|m4a|aac|wav|flac|ogg|opus|webm|aif|aiff|m4b)$/i, '');
    const meta = resolveLocalTrackDisplay(options?.title ?? rawBaseName, options?.artist);
    const localTrack: KaraokeTrackInput = {
      id: `local:studio:${file.name}:${file.size}:${file.lastModified}`,
      provider: 'local',
      title: meta.title,
      artist: meta.artist,
      duration_ms: 0,
      source_url: '',
      artwork_url: null,
      streamable: true,
      analytics_allowed: false,
      localFile: file,
      ...(options?.lyricLines?.length ? { lyricLines: options.lyricLines } : {}),
    };
    await this.loadTrack(localTrack, { autoplay: options?.autoplay });
    return localTrack;
  }

  async play(): Promise<boolean> {
    if (this.destroyed || !this.audio) return false;
    const seq = this.loadSeq;
    const initialEl = this.audio;
    const cap = this.snapshot.capability;
    const streamUrl = this.activeStreamUrl;

    if (this.activeBindOptions) {
      this.activeBindOptions.autoPlayOnFallback = true;
    }

    // Pause background app audio & YouTube before starting Studio playback
    this.onBeforePlay?.();

    let wiredDuringPlay = false;
    if (
      cap
      && this.graphAttemptedSeq !== seq
      && !this.sourceNode
      && this.snapshot.dspStatus !== 'cors-fallback'
    ) {
      if (this.activeBindOptions) {
        this.activeBindOptions.resumeTime = initialEl.currentTime || 0;
      }
      await this.wireWorkletForElement(initialEl, seq, cap);
      if (seq !== this.loadSeq || this.destroyed) return false;
      wiredDuringPlay = true;
    }

    const el = this.audio;
    if (!el) return false;

    if (!wiredDuringPlay && this.sourceNode) {
      this.syncWorkletParams(false);
    }

    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
      } catch {
        // Ignore resume failure
      }
    }

    try {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        await playPromise;
      }
      if (seq === this.loadSeq && !this.destroyed) {
        this.updateSnapshot({ playing: true, loading: false, error: null });
      }
      return true;
    } catch (err) {
      if (seq !== this.loadSeq || this.destroyed) return false;
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'AbortError') return false;

      if (cap?.requiresCorsProbe && this.snapshot.dspStatus !== 'cors-fallback' && streamUrl) {
        this.activateCorsNativeFallback(seq, streamUrl, el.currentTime || 0, true);
        return true;
      }

      this.updateSnapshot({
        playing: false,
        loading: false,
        error: 'Trình duyệt tạm chặn phát tự động. Hãy nhấn nút Phát để bắt đầu.',
      });
      return false;
    }
  }

  pause(): void {
    if (this.activeBindOptions) {
      this.activeBindOptions.autoPlayOnFallback = false;
    }
    if (!this.audio) {
      this.updateSnapshot({ playing: false });
      return;
    }
    try {
      this.audio.pause();
    } catch {
      // Ignore pause error
    }
    this.updateSnapshot({ playing: false });
  }

  async toggle(): Promise<boolean> {
    if (this.snapshot.playing) {
      this.pause();
      return false;
    }
    return this.play();
  }

  seek(seconds: number): void {
    const safeSec = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const maxDur = this.snapshot.duration > 0 ? this.snapshot.duration : safeSec;
    const clamped = Math.min(safeSec, maxDur);
    if (this.audio) {
      try {
        this.audio.currentTime = clamped;
      } catch {
        // Ignore seek failure when media not ready
      }
    }
    try {
      this.workletNode?.port.postMessage({ type: 'reset' });
    } catch {
      // Ignore port error
    }
    this.updateSnapshot({ currentTime: clamped });
  }

  setSemitones(semitones: number): number {
    const next = clampSemitones(semitones);
    this.updateSnapshot({
      semitones: next,
      pitchRatio: semitonesToPitchRatio(next),
    });
    this.syncWorkletParams(false);
    return next;
  }

  nudgeSemitones(delta: number): number {
    return this.setSemitones(this.snapshot.semitones + delta);
  }

  resetPitch(): void {
    this.setSemitones(0);
  }

  setVocalCut(amount: number): number {
    const next = clampVocalCut(amount);
    this.updateSnapshot({ vocalCut: next });
    this.syncWorkletParams(false);
    return next;
  }

  toggleVocalCut(): number {
    return this.setVocalCut(this.snapshot.vocalCut > 0 ? 0 : 0.85);
  }

  setVolume(volume: number): void {
    const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
    const isMuted = clamped === 0;
    if (this.gainNode && this.sourceNode) {
      this.gainNode.gain.value = isMuted ? 0 : clamped;
    } else if (this.audio) {
      this.audio.volume = clamped;
      this.audio.muted = isMuted;
    }
    this.updateSnapshot({ volume: clamped, muted: isMuted });
  }

  setMuted(muted: boolean): void {
    const nextMuted = Boolean(muted);
    const effective = nextMuted ? 0 : (this.snapshot.volume > 0 ? this.snapshot.volume : 0.7);
    if (this.gainNode && this.sourceNode) {
      this.gainNode.gain.value = effective;
    } else if (this.audio) {
      this.audio.muted = nextMuted;
      if (!nextMuted) this.audio.volume = effective;
    }
    this.updateSnapshot({
      muted: nextMuted,
      ...(!nextMuted && this.snapshot.volume === 0 ? { volume: effective } : {}),
    });
  }

  stop(): void {
    this.loadSeq += 1;
    this.teardownAudioElement();
    this.revokeOwnedObjectUrl();
    this.activeStreamUrl = null;
    this.updateSnapshot({
      playing: false,
      loading: false,
      currentTime: 0,
    });
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadSeq += 1;
    this.teardownAudioElement();
    this.revokeOwnedObjectUrl();
    this.activeStreamUrl = null;

    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }
    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // Ignore
      }
      this.gainNode = null;
    }
    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      try {
        if (ctx.state !== 'closed') {
          await ctx.close();
        }
      } catch {
        // Ignore close error
      }
    }

    this.updateSnapshot({
      playing: false,
      loading: false,
      dspStatus: 'idle',
    });
    this.listeners.clear();
  }
}
