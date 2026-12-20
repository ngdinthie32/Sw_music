import { useEffect, useRef, useSyncExternalStore } from 'react';
import { resolveOfficialYouTubeId, youtubeVideoIdPattern } from '@swmusic/contracts';
import { lyricsStore, type LyricsEntry, type LyricsTrackInput } from './lyricsStore';
import { playbackProgressStore } from './playbackProgressStore';
import type { RepeatMode } from './queueTransport';

export const AUTO_SKIP_SILENCE_STORAGE_KEY = 'sw:auto_skip_silence_v1';

export type SkipSegmentTuple = [number, number];

export interface AutoSkipToastNotice {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

const prefListeners = new Set<() => void>();

export function readAutoSkipSilenceEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(AUTO_SKIP_SILENCE_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage read errors
  }
  return true;
}

export function setAutoSkipSilenceEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_SKIP_SILENCE_STORAGE_KEY, String(Boolean(enabled)));
    }
  } catch {
    // Ignore storage write errors
  }
  prefListeners.forEach((fn) => fn());
}

export function subscribeAutoSkipSilence(listener: () => void): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function useAutoSkipSilenceEnabled(): boolean {
  return useSyncExternalStore(
    subscribeAutoSkipSilence,
    readAutoSkipSilenceEnabled,
    () => true,
  );
}

const clientSegmentCache = new Map<string, SkipSegmentTuple[]>();
const inFlightRequests = new Map<string, Promise<SkipSegmentTuple[]>>();
const segmentCacheListeners = new Set<() => void>();
let segmentCacheRevision = 0;

function notifySegmentCacheListeners(): void {
  segmentCacheRevision += 1;
  segmentCacheListeners.forEach((fn) => fn());
}

export function subscribeMvSkipCache(listener: () => void): () => void {
  segmentCacheListeners.add(listener);
  return () => {
    segmentCacheListeners.delete(listener);
  };
}

export function getMvSkipCacheRevision(): number {
  return segmentCacheRevision;
}

export function clearMvSkipClientCache(): void {
  clientSegmentCache.clear();
  inFlightRequests.clear();
  notifySegmentCacheListeners();
}

export function primeMvSkipClientCache(videoId: string, segments: SkipSegmentTuple[]): void {
  const norm = resolveOfficialYouTubeId(videoId.trim());
  if (norm) {
    clientSegmentCache.set(norm, segments);
    notifySegmentCacheListeners();
  }
}

export async function fetchMvSkipSegments(videoId: string): Promise<SkipSegmentTuple[]> {
  const norm = resolveOfficialYouTubeId(videoId.trim());
  if (!youtubeVideoIdPattern.test(norm)) return [];

  const cached = clientSegmentCache.get(norm);
  if (cached !== undefined) return cached;

  const existing = inFlightRequests.get(norm);
  if (existing) return existing;

  const req = (async (): Promise<SkipSegmentTuple[]> => {
    try {
      const res = await fetch(`/api/youtube/skip-segments?videoId=${encodeURIComponent(norm)}`);
      if (!res.ok) {
        clientSegmentCache.set(norm, []);
        notifySegmentCacheListeners();
        return [];
      }
      const data = await res.json() as { ok?: boolean; segments?: unknown };
      const parsed: SkipSegmentTuple[] = [];
      if (Array.isArray(data?.segments)) {
        for (const item of data.segments) {
          if (Array.isArray(item) && item.length >= 2) {
            const s = Number(item[0]);
            const e = Number(item[1]);
            if (Number.isFinite(s) && Number.isFinite(e) && e > s + 1.5) {
              parsed.push([Math.max(0, s), e]);
            }
          }
        }
      }
      clientSegmentCache.set(norm, parsed);
      notifySegmentCacheListeners();
      return parsed;
    } catch {
      return [];
    } finally {
      inFlightRequests.delete(norm);
    }
  })();

  inFlightRequests.set(norm, req);
  return req;
}

/**
 * Finds non-music intro end time if segment starts <= 2.0s and ends within [3s, duration * 0.45).
 */
export function findIntroSkipTarget(
  segments: readonly SkipSegmentTuple[],
  durationSec: number,
): number | null {
  if (!segments.length || !(durationSec > 0)) return null;
  const maxIntroEnd = durationSec * 0.45;
  for (const [startSec, endSec] of segments) {
    if (startSec <= 2.0 && endSec >= 3.0 && endSec < maxIntroEnd) {
      return endSec;
    }
  }
  return null;
}

/**
 * Tier 1 SponsorBlock outro detector: merges `music_offtopic` segments in the second half
 * (>= duration * 0.50) separated by <= 2.5s; if a merged segment extends to >= duration - 8.0s
 * and trims >= 2.5s, returns its startSec.
 */
export function findOutroSkipStart(
  segments: readonly SkipSegmentTuple[],
  durationSec: number,
): number | null {
  if (!segments.length || !(durationSec > 0)) return null;
  const minStart = durationSec * 0.50;
  const secondHalf = segments
    .filter(
      ([startSec, endSec]) =>
        Number.isFinite(startSec)
        && Number.isFinite(endSec)
        && endSec > startSec
        && startSec >= minStart,
    )
    .map(([startSec, endSec]): SkipSegmentTuple => [startSec, endSec])
    .sort((a, b) => a[0] - b[0]);

  if (!secondHalf.length) return null;

  const merged: SkipSegmentTuple[] = [];
  for (const [startSec, endSec] of secondHalf) {
    const prev = merged[merged.length - 1];
    if (prev && startSec - prev[1] <= 2.5) {
      prev[1] = Math.max(prev[1], endSec);
    } else {
      merged.push([startSec, endSec]);
    }
  }

  for (const [startSec, endSec] of merged) {
    if (endSec >= durationSec - 8.0 && durationSec - startSec >= 2.5) {
      return startSec;
    }
  }
  return null;
}

export interface CachedIntroOutroBounds {
  introEnd: number | null;
  outroStart: number | null;
}

export function extractTrackYouTubeVideoId(
  track: { id?: string; provider?: string; youtube_id?: string | null } | null | undefined,
): string | null {
  if (!track) return null;
  const raw =
    track.youtube_id
    || (typeof track.id === 'string' && track.id.startsWith('yt-')
      ? track.id.slice(3)
      : track.provider === 'youtube' && typeof track.id === 'string'
        ? track.id
        : '');
  if (!raw) return null;
  const norm = resolveOfficialYouTubeId(raw.trim());
  return youtubeVideoIdPattern.test(norm) ? norm : null;
}

export function getCachedIntroOutroBounds(
  videoId: string | null | undefined,
  durationSec: number,
): CachedIntroOutroBounds {
  if (!videoId || !(durationSec > 0)) {
    return { introEnd: null, outroStart: null };
  }
  const norm = resolveOfficialYouTubeId(videoId.trim());
  if (!norm || !youtubeVideoIdPattern.test(norm)) {
    return { introEnd: null, outroStart: null };
  }
  const segments = clientSegmentCache.get(norm);
  if (!segments || !segments.length) {
    return { introEnd: null, outroStart: null };
  }
  return {
    introEnd: findIntroSkipTarget(segments, durationSec),
    outroStart: findOutroSkipStart(segments, durationSec),
  };
}

export function useCachedIntroOutroBounds(
  videoId: string | null | undefined,
  durationSec: number,
): CachedIntroOutroBounds {
  useSyncExternalStore(
    subscribeMvSkipCache,
    getMvSkipCacheRevision,
    getMvSkipCacheRevision,
  );
  return getCachedIntroOutroBounds(videoId, durationSec);
}

export const LYRIC_PERCEPTUAL_LEAD_SEC = 0.10;

export interface OutroTrackMetaHint {
  title?: string;
  artist?: string;
  attribution_text?: string;
  album?: string;
}

const MV_OR_VIDEO_SIGN_RE =
  /\b(?:m\/v|mv|music\s*video|official\s*video|performance\s*video|dance\s*practice|live\s*performance|live\s*session|visualizer|lyric\s*video|lyrics\s*video|behind\s*the\s*scenes|teaser|trailer)\b/i;

const CLEAN_MASTER_AUDIO_RE =
  /(?:\s-\s*topic\b|\btopic$|\bofficial\s+audio\b|\baudio\s+official\b|\bprovided\s+to\s+youtube\s+by\b|[\(\[]\s*audio\s*[\)\]])/i;

export function shouldApplyUniversalTailTrim(
  trackMeta: OutroTrackMetaHint | null | undefined,
  durationSec: number,
  matchedDurationSec = 0,
): boolean {
  if (!trackMeta) return true;
  const titleAndAttr = `${trackMeta.title ?? ''} ${trackMeta.attribution_text ?? ''}`.trim();
  const fullMeta = `${trackMeta.title ?? ''} ${trackMeta.artist ?? ''} ${trackMeta.attribution_text ?? ''}`.trim();
  if (!fullMeta) return true;

  const hasMvOrLongVideoSign =
    MV_OR_VIDEO_SIGN_RE.test(titleAndAttr)
    || durationSec >= 330
    || (matchedDurationSec > 0 && durationSec - matchedDurationSec > 4.0);
  if (hasMvOrLongVideoSign) return true;

  const isCleanMasterAudio = CLEAN_MASTER_AUDIO_RE.test(fullMeta);
  return !isCleanMasterAudio;
}

export function computeMvIntroAutoShift(
  introEnd: number | null | undefined,
  matchedDurationSec: number | undefined,
  effectiveDurationSec: number,
  outroStart?: number | null,
): number {
  if (
    typeof introEnd !== 'number'
    || !Number.isFinite(introEnd)
    || !(introEnd > 0)
    || typeof matchedDurationSec !== 'number'
    || !Number.isFinite(matchedDurationSec)
    || !(matchedDurationSec > 0)
    || !Number.isFinite(effectiveDurationSec)
    || !(effectiveDurationSec > 0)
  ) {
    return 0;
  }

  const durationDelta = effectiveDurationSec - matchedDurationSec;
  if (durationDelta <= 3.5) {
    return 0;
  }

  const hasValidOutro =
    typeof outroStart === 'number'
    && Number.isFinite(outroStart)
    && outroStart > 0
    && outroStart < effectiveDurationSec;
  const outroLen = hasValidOutro ? Math.max(0, effectiveDurationSec - outroStart) : 0;

  if (hasValidOutro) {
    const expectedExcess = introEnd + outroLen;
    return Math.abs(durationDelta - expectedExcess) <= 6.5 ? -introEnd : 0;
  }

  if (durationDelta >= introEnd - 3 && durationDelta <= introEnd + 12) {
    return -introEnd;
  }
  return 0;
}

export function resolveLyricsSyncTiming({
  isYouTube,
  introEnd,
  outroStart,
  matchedDurationSec,
  effectiveDurationSec,
  positionSec,
  manualOffsetSec,
}: {
  isYouTube: boolean;
  introEnd: number | null | undefined;
  outroStart?: number | null;
  matchedDurationSec: number | undefined;
  effectiveDurationSec: number;
  positionSec: number;
  manualOffsetSec: number;
}): {
  autoShift: number;
  totalOffsetSec: number;
  effectiveTime: number;
} {
  const autoShift = isYouTube
    ? computeMvIntroAutoShift(introEnd, matchedDurationSec, effectiveDurationSec, outroStart)
    : 0;
  const totalOffsetSec = manualOffsetSec + autoShift;
  return {
    autoShift,
    totalOffsetSec,
    effectiveTime: positionSec + totalOffsetSec + LYRIC_PERCEPTUAL_LEAD_SEC,
  };
}

export interface OutroLyricsBoundsHint {
  status?: LyricsEntry['status'];
  matchedDurationSec?: number;
  lastLyricTime?: number;
  manualOffsetSec?: number;
}

/**
 * 3-Tier safe outro start resolver:
 * 1) Tier 1 (Merged SponsorBlock): merges `music_offtopic` segments at >= 50% duration (gap <= 2.5s),
 *    reaching >= duration - 8.0s and trimming >= 2.5s.
 * 2) Tier 2 (Studio recording cross-check): for tracks >= 60s with synced lyrics & matchedDurationSec > 0,
 *    computes expectedStudioEnd = (introEnd ?? 0) + matchedDurationSec; activates if excess is in [4.0s, 30.0s]
 *    and expectedStudioEnd >= (introEnd ?? 0) + lastLyricTime + 8.0s.
 * 3) Tier 3 (Universal Tail Trim): for all YouTube tracks >= 45s, starts 400ms smooth fade-out at
 *    `durationSec - 1.8s` (clamped to `>= realLastLyricTime + 4.5s` when synced lyrics exist).
 */
export function resolveEffectiveOutroStart(
  segments: readonly SkipSegmentTuple[],
  durationSec: number,
  introEnd: number | null = findIntroSkipTarget(segments, durationSec),
  lyricsHint?: OutroLyricsBoundsHint | null,
  trackMeta?: OutroTrackMetaHint | null,
): number | null {
  if (!(durationSec > 0) || !Number.isFinite(durationSec)) return null;

  // Tier 1: SponsorBlock merged tail segments
  const tier1 = findOutroSkipStart(segments, durationSec);
  if (tier1 !== null) return tier1;

  const hasSyncedLyrics =
    lyricsHint?.status === 'synced'
    && typeof lyricsHint.lastLyricTime === 'number'
    && Number.isFinite(lyricsHint.lastLyricTime)
    && lyricsHint.lastLyricTime >= 0;
  const matchedDur =
    typeof lyricsHint?.matchedDurationSec === 'number'
    && Number.isFinite(lyricsHint.matchedDurationSec)
    && lyricsHint.matchedDurationSec > 0
      ? lyricsHint.matchedDurationSec
      : 0;
  const safeIntro =
    introEnd !== null && Number.isFinite(introEnd) && introEnd > 0 ? introEnd : 0;

  // Tier 2: Studio recording duration cross-check from lyricsStore
  if (durationSec >= 60 && hasSyncedLyrics && matchedDur > 0) {
    const expectedStudioEnd = safeIntro + matchedDur;
    const excessSec = durationSec - expectedStudioEnd;
    if (
      excessSec >= 4.0
      && excessSec <= 30.0
      && expectedStudioEnd >= safeIntro + lyricsHint!.lastLyricTime! + 8.0
    ) {
      return Math.round(expectedStudioEnd * 1000) / 1000;
    }
  }

  // Tier 3: Universal Tail Trim (only for MVs/long videos or non-`- Topic` / non-`Official Audio` uploads)
  if (durationSec >= 45 && shouldApplyUniversalTailTrim(trackMeta, durationSec, matchedDur)) {
    let tailTrimStart = durationSec - 1.8;
    if (hasSyncedLyrics) {
      const autoShift = computeMvIntroAutoShift(safeIntro, matchedDur, durationSec);
      const manualOffset =
        typeof lyricsHint?.manualOffsetSec === 'number' && Number.isFinite(lyricsHint.manualOffsetSec)
          ? lyricsHint.manualOffsetSec
          : 0;
      const realLastLyricTime = lyricsHint!.lastLyricTime! - manualOffset - autoShift;
      tailTrimStart = Math.max(tailTrimStart, realLastLyricTime + 4.5);
    }
    if (tailTrimStart < durationSec - 0.35) {
      return Math.round(tailTrimStart * 1000) / 1000;
    }
  }

  return null;
}

export interface MvSkipEngineCallbacks {
  getEnabled: () => boolean;
  isTemporarilySuspended: () => boolean;
  getRepeatMode: () => RepeatMode;
  getUserAudibleVolume: () => number;
  setPlayerVolume: (vol: number) => void;
  onSeek: (targetSec: number) => void;
  onAdvanceNext: (info?: { naturalOutroEnd: boolean }) => void;
  onOutroCompleted?: () => void;
  onNotify?: (notice: AutoSkipToastNotice) => void;
  getLyricsHint?: () => OutroLyricsBoundsHint | null;
  getTrackMeta?: () => OutroTrackMetaHint | null;
}

export interface MvSkipController {
  setSession: (videoId: string | null, sessionToken?: string | number, hadInitialPendingSeek?: boolean) => void;
  setSegments: (segments: SkipSegmentTuple[]) => void;
  setPlaying: (playing: boolean) => void;
  onProgress: (positionSec: number, durationSec: number) => void;
  cancelFadeAndRestoreVolume: () => void;
  dispose: () => void;
}

const FADE_STEP_MS = 100;
const FADE_STEPS = 4;

/**
 * Stateful per-session MV intro/outro skip & 400ms smooth fade-out controller.
 * Strictly restores user volume on track switch, manual seek-back, pause, cancel, or disposal.
 */
export function createMvSkipController(callbacks: MvSkipEngineCallbacks): MvSkipController {
  let activeKey: string | null = null;
  let activeVideoId: string | null = null;
  let segments: SkipSegmentTuple[] = [];
  let playing = false;
  let introHandled = false;
  let outroCompleted = false;
  let fadeTimer: ReturnType<typeof setInterval> | null = null;
  let fadeStep = 0;

  const resolveControllerLyricsHint = (): OutroLyricsBoundsHint | null => {
    const provided = callbacks.getLyricsHint?.();
    if (provided) return provided;
    if (!activeVideoId) return null;
    const ytTrackId = `yt-${activeVideoId}`;
    const byPrefixed = lyricsStore.getEntry({ id: ytTrackId, title: '', artist: '' });
    const entry = byPrefixed.status !== 'idle'
      ? byPrefixed
      : lyricsStore.getEntry({ id: activeVideoId, title: '', artist: '' });
    if (entry.status !== 'synced' || entry.lines.length === 0) return null;
    return {
      status: entry.status,
      matchedDurationSec: entry.matchedDurationSec,
      lastLyricTime: entry.lines[entry.lines.length - 1]?.time,
      manualOffsetSec: lyricsStore.getOffset(ytTrackId) || lyricsStore.getOffset(activeVideoId),
    };
  };

  const restoreVolumeNow = () => {
    const userVol = Math.max(0, Math.min(1, callbacks.getUserAudibleVolume()));
    callbacks.setPlayerVolume(userVol);
  };

  const cancelFadeAndRestoreVolume = () => {
    if (fadeTimer !== null) {
      clearInterval(fadeTimer);
      fadeTimer = null;
      fadeStep = 0;
      restoreVolumeNow();
    }
  };

  const startOutroFade = (introEnd: number | null) => {
    if (fadeTimer !== null || outroCompleted) return;
    const sessionAtStart = activeKey;
    fadeStep = 0;

    fadeTimer = setInterval(() => {
      if (sessionAtStart !== activeKey || !playing || !callbacks.getEnabled() || callbacks.isTemporarilySuspended()) {
        cancelFadeAndRestoreVolume();
        return;
      }

      fadeStep += 1;
      const baseVol = Math.max(0, Math.min(1, callbacks.getUserAudibleVolume()));
      const factor = Math.max(0, (FADE_STEPS - fadeStep) / FADE_STEPS);
      callbacks.setPlayerVolume(Math.round(baseVol * factor * 1000) / 1000);

      if (fadeStep >= FADE_STEPS) {
        clearInterval(fadeTimer!);
        fadeTimer = null;
        fadeStep = 0;
        outroCompleted = true;

        // Mandatory guardrail: restore original user volume immediately before & after advancing
        restoreVolumeNow();
        if (callbacks.getRepeatMode() === 'one') {
          outroCompleted = false;
          callbacks.onOutroCompleted?.();
          callbacks.onSeek(introEnd ?? 0);
          restoreVolumeNow();
        } else {
          callbacks.onOutroCompleted?.();
          callbacks.onAdvanceNext({ naturalOutroEnd: true });
          restoreVolumeNow();
        }
      }
    }, FADE_STEP_MS);
  };

  return {
    setSession(videoId, sessionToken = 0, hadInitialPendingSeek = false) {
      const cleanId = videoId ? resolveOfficialYouTubeId(videoId.trim()) : '';
      const nextKey = cleanId && youtubeVideoIdPattern.test(cleanId) ? `${cleanId}:${sessionToken}` : null;
      if (nextKey === activeKey) {
        if (hadInitialPendingSeek) introHandled = true;
        return;
      }

      const wasFading = fadeTimer !== null;
      if (fadeTimer !== null) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        fadeStep = 0;
      }
      activeKey = nextKey;
      activeVideoId = nextKey ? cleanId : null;
      segments = [];
      introHandled = Boolean(hadInitialPendingSeek);
      outroCompleted = false;

      // Always restore user volume on track switch so the next track is never muted
      if (wasFading || nextKey !== null) {
        restoreVolumeNow();
      }
    },

    setSegments(nextSegments) {
      segments = nextSegments.slice();
    },

    setPlaying(nextPlaying) {
      playing = nextPlaying;
      if (!playing && fadeTimer !== null) {
        cancelFadeAndRestoreVolume();
      }
    },

    onProgress(positionSec, durationSec) {
      if (!activeKey || !(durationSec > 0)) return;

      if (!callbacks.getEnabled() || callbacks.isTemporarilySuspended()) {
        if (fadeTimer !== null) cancelFadeAndRestoreVolume();
        return;
      }

      const introEnd = findIntroSkipTarget(segments, durationSec);
      const outroStart = resolveEffectiveOutroStart(
        segments,
        durationSec,
        introEnd,
        resolveControllerLyricsHint(),
        callbacks.getTrackMeta?.() ?? null,
      );

      // If user manually scrubbed backward before outroStart, cancel fade & restore volume immediately
      if (outroStart !== null && positionSec < outroStart - 0.5) {
        if (fadeTimer !== null) {
          cancelFadeAndRestoreVolume();
        }
        if (outroCompleted) {
          outroCompleted = false;
        }
      }

      if (!playing) return;

      // 1. Intro Skip (runs at most once near the beginning of the track)
      if (introEnd !== null && !introHandled) {
        if (positionSec > introEnd) {
          introHandled = true;
        } else if (positionSec <= 4.0 && positionSec < introEnd - 0.4) {
          introHandled = true;
          const jumpedSec = introEnd - positionSec;
          const sessionForUndo = activeKey;
          callbacks.onSeek(introEnd);
          if (jumpedSec >= 8) {
            callbacks.onNotify?.({
              message: 'Đã bỏ qua đoạn mở đầu',
              actionLabel: 'Phát từ đầu',
              durationMs: 5000,
              onAction: () => {
                if (activeKey !== sessionForUndo) return;
                introHandled = true;
                cancelFadeAndRestoreVolume();
                callbacks.onSeek(0);
              },
            });
          }
          return;
        }
      }

      // 2. Outro Skip + 400ms Smooth Fade-out
      if (outroStart !== null && !outroCompleted && fadeTimer === null && positionSec >= outroStart) {
        startOutroFade(introEnd);
      }
    },

    cancelFadeAndRestoreVolume,

    dispose() {
      cancelFadeAndRestoreVolume();
      activeKey = null;
      activeVideoId = null;
      segments = [];
    },
  };
}

export interface UseMvAutoSkipOptions {
  enabled?: boolean;
  videoId: string | null;
  track?: (LyricsTrackInput & OutroTrackMetaHint) | null;
  playRequestId?: number;
  playing: boolean;
  inLiveJam: boolean;
  hasPendingSeek: () => boolean;
  repeat: RepeatMode;
  audibleVolume: number;
  setYouTubeVolume: (vol: number) => void;
  onSeek: (sec: number) => void;
  onAdvanceNext: (info?: { naturalOutroEnd: boolean }) => void;
  onOutroCompleted?: () => void;
  onNotify?: (notice: AutoSkipToastNotice) => void;
}

export function useMvAutoSkip({
  enabled = true,
  videoId,
  track = null,
  playRequestId = 0,
  playing,
  inLiveJam,
  hasPendingSeek,
  repeat,
  audibleVolume,
  setYouTubeVolume,
  onSeek,
  onAdvanceNext,
  onOutroCompleted,
  onNotify,
}: UseMvAutoSkipOptions): void {
  const autoSkipPreference = useAutoSkipSilenceEnabled();
  const autoSkipEnabled = enabled && autoSkipPreference;

  const liveRefs = useRef({
    track,
    autoSkipEnabled,
    inLiveJam,
    hasPendingSeek,
    repeat,
    audibleVolume,
    setYouTubeVolume,
    onSeek,
    onAdvanceNext,
    onOutroCompleted,
    onNotify,
  });
  liveRefs.current = {
    track,
    autoSkipEnabled,
    inLiveJam,
    hasPendingSeek,
    repeat,
    audibleVolume,
    setYouTubeVolume,
    onSeek,
    onAdvanceNext,
    onOutroCompleted,
    onNotify,
  };

  const controllerRef = useRef<MvSkipController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createMvSkipController({
      getEnabled: () => liveRefs.current.autoSkipEnabled,
      isTemporarilySuspended: () =>
        liveRefs.current.inLiveJam || liveRefs.current.hasPendingSeek(),
      getRepeatMode: () => liveRefs.current.repeat,
      getUserAudibleVolume: () => liveRefs.current.audibleVolume,
      setPlayerVolume: (vol) => liveRefs.current.setYouTubeVolume(vol),
      onSeek: (sec) => liveRefs.current.onSeek(sec),
      onAdvanceNext: (info) => liveRefs.current.onAdvanceNext(info),
      onOutroCompleted: () => liveRefs.current.onOutroCompleted?.(),
      onNotify: (notice) => liveRefs.current.onNotify?.(notice),
      getTrackMeta: () => liveRefs.current.track ?? null,
      getLyricsHint: () => {
        const curTrack = liveRefs.current.track;
        if (!curTrack) return null;
        const entry = lyricsStore.getEntry(curTrack);
        if (entry.status !== 'synced' || entry.lines.length === 0) return null;
        return {
          status: entry.status,
          matchedDurationSec: entry.matchedDurationSec,
          lastLyricTime: entry.lines[entry.lines.length - 1]?.time,
          manualOffsetSec: lyricsStore.getOffset(curTrack),
        };
      },
    });
  }

  useEffect(() => {
    const ctrl = controllerRef.current!;
    ctrl.setPlaying(playing);
  }, [playing]);

  useEffect(() => {
    if (!autoSkipEnabled || inLiveJam) {
      controllerRef.current?.cancelFadeAndRestoreVolume();
    }
  }, [autoSkipEnabled, inLiveJam]);

  useEffect(() => {
    const ctrl = controllerRef.current!;
    if (!videoId || !enabled) {
      ctrl.setSession(null);
      return undefined;
    }

    const cleanId = resolveOfficialYouTubeId(videoId);
    const hadSeek = liveRefs.current.hasPendingSeek();
    ctrl.setSession(cleanId, playRequestId, hadSeek);

    let cancelled = false;
    void fetchMvSkipSegments(cleanId).then((segs) => {
      if (cancelled) return;
      ctrl.setSegments(segs);
      const snap = playbackProgressStore.getSnapshot();
      ctrl.onProgress(snap.position, snap.duration);
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, playRequestId, videoId]);

  useEffect(() => {
    const ctrl = controllerRef.current!;
    const unsub = playbackProgressStore.subscribe(() => {
      const snap = playbackProgressStore.getSnapshot();
      ctrl.onProgress(snap.position, snap.duration);
    });
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);
}
