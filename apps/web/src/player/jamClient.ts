import type { Track } from '@swmusic/contracts';
import { extractNormalizedYouTubeId } from './shareLinks';

export const JAM_SESSION_STORAGE_KEY = 'sw_jam_session_v1';
export const JAM_GUEST_NAME_STORAGE_KEY = 'sw_jam_guest_name_v1';

export const JAM_TRACK_GRACE_MS = 3000;
export const JAM_SEEK_COOLDOWN_MS = 2500;
export const JAM_DRIFT_THRESHOLD_SEC = 1.0;

export type JamReactionKind = 'fire' | 'heart' | 'headphones' | 'sparkles';
export type JamPlaybackAction = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek';

export type JamQueuedTrack = Track & {
  jam_added_by?: string;
};

export interface JamParticipant {
  id: string;
  displayName: string;
  memberTag: string;
  avatarHue: number;
  isHost: boolean;
  joinedAtMs: number;
  connected: boolean;
}

export interface JamPendingTrackRequest {
  requestId: string;
  participantId: string;
  displayName: string;
  memberTag: string;
  track: JamQueuedTrack;
  createdAtMs: number;
}

export interface JamRoomSnapshot {
  code: string;
  hostParticipantId: string;
  hostName: string;
  track: Track | null;
  playing: boolean;
  basePositionSec: number;
  serverTimeMs: number;
  upcoming: JamQueuedTrack[];
  pendingRequests: JamPendingTrackRequest[];
  members: JamParticipant[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface JamMemberKickedEvent {
  participantId: string;
  code: string;
}

export interface JamGuestRequestEvent {
  requestId: string;
  kind: 'queue_add' | 'playback_control';
  participantId: string;
  displayName: string;
  track?: JamQueuedTrack;
  action?: JamPlaybackAction;
  positionSec?: number;
  createdAtMs: number;
}

export interface JamReactionEvent {
  id: string;
  kind: JamReactionKind;
  participantId: string | null;
  displayName: string;
  createdAtMs: number;
}

export interface StoredJamSession {
  roomCode: string;
  participantId: string;
  participantToken?: string | null;
  hostToken: string | null;
  guestName: string;
}

export function normalizeJamCodeInput(raw: string): string | null {
  const digits = raw.replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

export function formatJamCodeInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

export function isLocalJamUnsupportedTrack(track: Track | null | undefined): boolean {
  if (!track) return false;
  if (track.id.startsWith('local:')) return true;
  if ((track as { provider?: string }).provider === 'local') return true;
  if (track.source_url?.startsWith('blob:') || track.stream_url?.startsWith('blob:')) return true;
  if ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile)) return true;
  return false;
}

export function prepareTrackForJamSync(track: Track, addedBy?: string): JamQueuedTrack | null {
  if (isLocalJamUnsupportedTrack(track)) return null;
  const ytId = extractNormalizedYouTubeId(track);
  const isYt = track.provider === 'youtube' || Boolean(ytId) || track.id.startsWith('yt-');
  return {
    id: track.id,
    ...(isYt ? { provider: 'youtube' as const } : track.provider ? { provider: track.provider } : {}),
    ...(ytId ? { youtube_id: ytId } : track.youtube_id ? { youtube_id: track.youtube_id } : {}),
    title: track.title,
    artist: track.artist,
    ...(track.album ? { album: track.album } : {}),
    duration_ms: track.duration_ms || 0,
    source_url: track.source_url || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : 'https://swmusic.local/track'),
    artwork_url: track.artwork_url ?? (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null),
    ...(track.stream_url && !isYt ? { stream_url: track.stream_url } : {}),
    streamable: isYt ? false : Boolean(track.streamable),
    ...(typeof track.embeddable === 'boolean' ? { embeddable: track.embeddable } : {}),
    ...(track.license_type ? { license_type: track.license_type } : {}),
    ...(track.license_url ? { license_url: track.license_url } : {}),
    ...(track.attribution_text ? { attribution_text: track.attribution_text } : {}),
    analytics_allowed: isYt ? false : track.analytics_allowed === true,
    ...(addedBy ? { jam_added_by: addedBy } : {}),
  };
}

export function readStoredJamSession(): StoredJamSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(JAM_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredJamSession>;
    const code = typeof parsed.roomCode === 'string' ? normalizeJamCodeInput(parsed.roomCode) : null;
    const participantId = typeof parsed.participantId === 'string' ? parsed.participantId.trim() : '';
    if (!code || !participantId) return null;
    return {
      roomCode: code,
      participantId,
      participantToken:
        typeof parsed.participantToken === 'string' && parsed.participantToken.trim()
          ? parsed.participantToken.trim()
          : null,
      hostToken: typeof parsed.hostToken === 'string' && parsed.hostToken.trim() ? parsed.hostToken.trim() : null,
      guestName: typeof parsed.guestName === 'string' ? parsed.guestName.trim() : '',
    };
  } catch {
    return null;
  }
}

export function writeStoredJamSession(session: StoredJamSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(JAM_SESSION_STORAGE_KEY, JSON.stringify(session));
    if (session.guestName.trim()) {
      window.sessionStorage.setItem(JAM_GUEST_NAME_STORAGE_KEY, session.guestName.trim());
    }
  } catch {
    // sessionStorage unavailable
  }
}

export function clearStoredJamSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(JAM_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function readSavedJamGuestName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(JAM_GUEST_NAME_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function writeSavedJamGuestName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = name.trim().slice(0, 40);
    if (trimmed) {
      window.sessionStorage.setItem(JAM_GUEST_NAME_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore
  }
}

export function buildJamInviteUrl(
  code: string,
  lanIp?: string | null,
  loc: Pick<Location, 'protocol' | 'hostname' | 'port' | 'origin'> | null = typeof window !== 'undefined' ? window.location : null,
): string {
  const digits = code.replace(/\D/g, '');
  if (!loc) return `/jam/${digits}`;
  const isLoopback = loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
  if (isLoopback && lanIp && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(lanIp.trim())) {
    const portPart = loc.port ? `:${loc.port}` : '';
    return `${loc.protocol}//${lanIp.trim()}${portPart}/jam/${digits}`;
  }
  return `${loc.origin}/jam/${digits}`;
}

export function resolveJamTrackKey(track: Track | null | undefined): string | null {
  if (!track) return null;
  const ytId = extractNormalizedYouTubeId(track);
  if (ytId) return `yt:${ytId}`;
  return track.id || null;
}

const snapshotReceivedAtMap = new WeakMap<object, number>();

export function stampJamSnapshot<T extends Pick<JamRoomSnapshot, 'serverTimeMs'>>(
  room: T,
  receivedAtLocalMs = Date.now(),
): T {
  if (room && typeof room === 'object') {
    snapshotReceivedAtMap.set(room, receivedAtLocalMs);
  }
  return room;
}

export function computeTargetPositionSec(
  room: Pick<JamRoomSnapshot, 'playing' | 'basePositionSec' | 'serverTimeMs'> & {
    receivedAtLocalMs?: number;
  },
  nowMs = Date.now(),
  clockOffsetMs?: number,
): number {
  if (!room.playing) {
    return Math.max(0, room.basePositionSec);
  }
  const anchorLocalMs =
    typeof clockOffsetMs === 'number' && Number.isFinite(clockOffsetMs)
      ? room.serverTimeMs + clockOffsetMs
      : typeof room.receivedAtLocalMs === 'number' && Number.isFinite(room.receivedAtLocalMs)
        ? room.receivedAtLocalMs
        : (room && typeof room === 'object' ? snapshotReceivedAtMap.get(room) : undefined) ?? room.serverTimeMs;
  const elapsed = Math.max(0, (nowMs - anchorLocalMs) / 1000);
  return Math.max(0, room.basePositionSec + elapsed);
}

export interface ListenerSyncEvaluation {
  action: 'none' | 'load_track' | 'seek_and_play_state' | 'play_state_only';
  targetPosSec: number;
  shouldPlay: boolean;
  shouldSeek: boolean;
}

/**
 * Enforces the 3000ms buffer grace lock on track switches / loading states
 * and 2500ms cooldown + 1.5s drift threshold so YouTube IFrame never stutters.
 */
export class JamListenerSyncGuard {
  private lastTrackKey: string | null = null;
  private trackGraceUntilMs = 0;
  private lastSeekAtMs = -Infinity;

  reset(): void {
    this.lastTrackKey = null;
    this.trackGraceUntilMs = 0;
    this.lastSeekAtMs = -Infinity;
  }

  evaluate(params: {
    room: JamRoomSnapshot;
    localTrack: Track | null;
    localPlaying: boolean;
    localPositionSec: number;
    isBufferingOrLoading: boolean;
    nowMs?: number;
    clockOffsetMs?: number;
    forceManual?: boolean;
  }): ListenerSyncEvaluation {
    const nowMs = params.nowMs ?? Date.now();
    const { room, localTrack, localPlaying, localPositionSec, isBufferingOrLoading, clockOffsetMs, forceManual = false } = params;

    if (!room.track) {
      this.lastTrackKey = null;
      return {
        action: 'none',
        targetPosSec: 0,
        shouldPlay: false,
        shouldSeek: false,
      };
    }

    const hostKey = resolveJamTrackKey(room.track);
    const localKey = resolveJamTrackKey(localTrack);
    const targetPosSec = computeTargetPositionSec(room, nowMs, clockOffsetMs);

    if (!hostKey) {
      return { action: 'none', targetPosSec, shouldPlay: room.playing, shouldSeek: false };
    }

    // Track switched or Listener has not loaded Host's track yet
    if (localKey !== hostKey || this.lastTrackKey !== hostKey) {
      this.lastTrackKey = hostKey;
      this.trackGraceUntilMs = nowMs + JAM_TRACK_GRACE_MS;

      if (forceManual) {
        this.lastSeekAtMs = nowMs;
        return {
          action: 'load_track',
          targetPosSec,
          shouldPlay: room.playing,
          shouldSeek: targetPosSec > 0.5,
        };
      }

      // Automatic track switch: load track and strictly block seek() during the 3000ms buffer grace window
      return {
        action: 'load_track',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: false,
      };
    }

    // Manual resync button ("Đồng bộ nhịp" / "Chạm để bắt nhịp nghe chung" when same track is loaded)
    if (forceManual) {
      this.lastSeekAtMs = nowMs;
      return {
        action: 'seek_and_play_state',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: true,
      };
    }

    // Never call seek() while player is loading or buffering; hold grace window
    if (isBufferingOrLoading) {
      return {
        action: 'none',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: false,
      };
    }

    // Strictly suppress drift-correction seek() inside the first 3000ms after a track change
    if (nowMs < this.trackGraceUntilMs) {
      return {
        action: localPlaying !== room.playing ? 'play_state_only' : 'none',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: false,
      };
    }

    const driftSec = Math.abs(localPositionSec - targetPosSec);
    const cooldownReady = nowMs - this.lastSeekAtMs >= JAM_SEEK_COOLDOWN_MS;

    if (driftSec > JAM_DRIFT_THRESHOLD_SEC && cooldownReady) {
      this.lastSeekAtMs = nowMs;
      return {
        action: 'seek_and_play_state',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: true,
      };
    }

    if (localPlaying !== room.playing) {
      return {
        action: 'play_state_only',
        targetPosSec,
        shouldPlay: room.playing,
        shouldSeek: false,
      };
    }

    return {
      action: 'none',
      targetPosSec,
      shouldPlay: room.playing,
      shouldSeek: false,
    };
  }
}

export interface JamStreamHandlers {
  onSnapshot?: (room: JamRoomSnapshot) => void;
  onMemberJoined?: (room: JamRoomSnapshot) => void;
  onMemberLeft?: (room: JamRoomSnapshot) => void;
  onMemberKicked?: (ev: JamMemberKickedEvent) => void;
  onGuestRequest?: (req: JamGuestRequestEvent) => void;
  onReaction?: (reaction: JamReactionEvent) => void;
  onRoomEnded?: (reason: string) => void;
}

export function connectJamEventStream(
  code: string,
  participantId: string,
  handlers: JamStreamHandlers,
  participantToken?: string | null,
): () => void {
  const cleanCode = normalizeJamCodeInput(code) ?? code;
  const query = new URLSearchParams({ participantId });
  if (participantToken && participantToken.trim()) {
    query.set('token', participantToken.trim());
  }
  const url = `/api/jam/${encodeURIComponent(cleanCode)}/events?${query.toString()}`;

  if (typeof window !== 'undefined' && typeof window.EventSource === 'function') {
    const es = new window.EventSource(url);

    const parseJson = <T,>(ev: MessageEvent): T | null => {
      try {
        return JSON.parse(String(ev.data)) as T;
      } catch {
        return null;
      }
    };

    es.addEventListener('snapshot', (ev) => {
      const data = parseJson<{ room?: JamRoomSnapshot }>(ev as MessageEvent);
      if (data?.room) handlers.onSnapshot?.(stampJamSnapshot(data.room));
    });

    es.addEventListener('member_joined', (ev) => {
      const data = parseJson<{ room?: JamRoomSnapshot }>(ev as MessageEvent);
      if (data?.room) handlers.onMemberJoined?.(stampJamSnapshot(data.room));
    });

    es.addEventListener('member_left', (ev) => {
      const data = parseJson<{ room?: JamRoomSnapshot }>(ev as MessageEvent);
      if (data?.room) handlers.onMemberLeft?.(stampJamSnapshot(data.room));
    });

    es.addEventListener('member_kicked', (ev) => {
      const data = parseJson<JamMemberKickedEvent>(ev as MessageEvent);
      if (data?.participantId) {
        handlers.onMemberKicked?.(data);
        es.close();
      }
    });

    es.addEventListener('guest_request', (ev) => {
      const data = parseJson<JamGuestRequestEvent>(ev as MessageEvent);
      if (data?.kind) handlers.onGuestRequest?.(data);
    });

    es.addEventListener('reaction', (ev) => {
      const data = parseJson<JamReactionEvent>(ev as MessageEvent);
      if (data?.kind) handlers.onReaction?.(data);
    });

    es.addEventListener('room_ended', (ev) => {
      const data = parseJson<{ reason?: string }>(ev as MessageEvent);
      handlers.onRoomEnded?.(data?.reason ?? 'host_ended');
      es.close();
    });

    return () => {
      es.close();
    };
  }

  // Fallback lightweight poll ONLY when EventSource is absent (e.g. stripped test DOM)
  let stopped = false;
  const poll = async () => {
    if (stopped) return;
    try {
      const res = await fetch(`/api/jam/${encodeURIComponent(cleanCode)}`);
      if (stopped) return;
      if (res.status === 404) {
        handlers.onRoomEnded?.('room_not_found');
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { room?: JamRoomSnapshot };
        if (data.room && !stopped) {
          handlers.onSnapshot?.(stampJamSnapshot(data.room));
        }
      }
    } catch {
      // ignore transient network errors
    }
  };
  void poll();
  const timer = setInterval(() => void poll(), 2500);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
