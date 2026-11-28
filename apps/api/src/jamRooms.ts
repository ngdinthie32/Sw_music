import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import os from 'node:os';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Track } from '@swmusic/contracts';
import { resolveSafeCorsOrigin } from './artworkProxy';

export const MAX_JAM_ROOMS = 200;
export const MAX_JAM_MEMBERS = 16;
export const JAM_ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const JAM_SWEEP_INTERVAL_MS = 60_000;
const SSE_HEARTBEAT_MS = 15_000;
const JAM_RATE_LIMIT = { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } } as const;

export type JamReactionKind = 'fire' | 'heart' | 'headphones' | 'sparkles';
const VALID_REACTIONS = new Set<JamReactionKind>(['fire', 'heart', 'headphones', 'sparkles']);

export type JamPlaybackAction = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek';
const VALID_PLAYBACK_ACTIONS = new Set<JamPlaybackAction>(['play', 'pause', 'toggle', 'next', 'prev', 'seek']);

export type JamQueuedTrack = Track & {
  jam_added_by?: string;
};

export interface JamParticipant {
  id: string;
  displayName: string;
  isHost: boolean;
  joinedAtMs: number;
  connected: boolean;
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
  allowGuestControl: boolean;
  members: JamParticipant[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface JamGuestRequestPayload {
  requestId: string;
  kind: 'queue_add' | 'playback_control';
  participantId: string;
  displayName: string;
  track?: JamQueuedTrack;
  action?: JamPlaybackAction;
  positionSec?: number;
  createdAtMs: number;
}

export interface JamReactionPayload {
  id: string;
  kind: JamReactionKind;
  participantId: string | null;
  displayName: string;
  createdAtMs: number;
}

interface SseClient {
  id: string;
  participantId: string | null;
  res: ServerResponse;
  pingTimer: ReturnType<typeof setInterval>;
}

interface ReactionBucket {
  tokens: number;
  lastRefillMs: number;
}

interface JamRoomInternal {
  code: string;
  hostToken: string;
  hostParticipantId: string;
  track: Track | null;
  playing: boolean;
  basePositionSec: number;
  serverTimeMs: number;
  upcoming: JamQueuedTrack[];
  allowGuestControl: boolean;
  members: Map<string, JamParticipant>;
  clients: Map<string, SseClient>;
  reactionBuckets: Map<string, ReactionBucket>;
  createdAtMs: number;
  updatedAtMs: number;
}

export function normalizeJamCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

function cleanDisplayName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return cleaned || fallback;
}

function clampPositionSec(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(86_400, Math.round(n * 100) / 100);
}

function isLocalOnlyTrack(raw: Record<string, unknown>): boolean {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const sourceUrl = typeof raw.source_url === 'string' ? raw.source_url.trim() : '';
  const streamUrl = typeof raw.stream_url === 'string' ? raw.stream_url.trim() : '';
  if (id.startsWith('local:')) return true;
  if (raw.provider === 'local') return true;
  if (sourceUrl.startsWith('blob:') || streamUrl.startsWith('blob:')) return true;
  if (raw.localFile !== undefined && raw.localFile !== null) return true;
  return false;
}

export function sanitizeJamTrack(
  raw: unknown,
  addedBy?: string,
): { ok: true; track: JamQueuedTrack } | { ok: false; error: 'local_track_unsupported' | 'invalid_track' } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid_track' };
  }
  const obj = raw as Record<string, unknown>;
  if (isLocalOnlyTrack(obj)) {
    return { ok: false, error: 'local_track_unsupported' };
  }

  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 160) : '';
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 300) : '';
  const artist = typeof obj.artist === 'string' ? obj.artist.trim().slice(0, 200) : '';
  if (!id || !title || !artist) {
    return { ok: false, error: 'invalid_track' };
  }

  const ytId = typeof obj.youtube_id === 'string' && obj.youtube_id.trim()
    ? obj.youtube_id.trim().slice(0, 32)
    : undefined;
  const isYouTube = obj.provider === 'youtube' || Boolean(ytId) || id.startsWith('yt-');
  const provider = isYouTube
    ? ('youtube' as const)
    : obj.provider === 'audius' || obj.provider === 'jamendo' || obj.provider === 'incompetech'
      ? obj.provider
      : undefined;

  const durationNum = Number(obj.duration_ms ?? 0);
  const duration_ms = Number.isFinite(durationNum) && durationNum >= 0 ? Math.round(durationNum) : 0;

  const source_url = typeof obj.source_url === 'string' && obj.source_url.trim().startsWith('http')
    ? obj.source_url.trim().slice(0, 512)
    : (ytId ? `https://www.youtube.com/watch?v=${ytId}` : 'https://swmusic.local/track');

  const artwork_url = typeof obj.artwork_url === 'string' && obj.artwork_url.trim().startsWith('http')
    ? obj.artwork_url.trim().slice(0, 512)
    : null;

  const stream_url = !isYouTube && typeof obj.stream_url === 'string' && obj.stream_url.trim().startsWith('http')
    ? obj.stream_url.trim().slice(0, 512)
    : undefined;

  const cleanAddedBy = addedBy
    ? cleanDisplayName(addedBy, '')
    : (typeof obj.jam_added_by === 'string' ? cleanDisplayName(obj.jam_added_by, '') : '');

  const sanitized: JamQueuedTrack = {
    id,
    ...(provider ? { provider } : {}),
    ...(ytId ? { youtube_id: ytId } : {}),
    title,
    artist,
    ...(typeof obj.album === 'string' && obj.album.trim() ? { album: obj.album.trim().slice(0, 200) } : {}),
    duration_ms,
    source_url,
    artwork_url,
    ...(stream_url ? { stream_url } : {}),
    streamable: isYouTube ? false : Boolean(obj.streamable),
    ...(typeof obj.embeddable === 'boolean' ? { embeddable: obj.embeddable } : {}),
    ...(typeof obj.license_type === 'string' ? { license_type: obj.license_type.slice(0, 120) } : {}),
    ...(typeof obj.license_url === 'string' && obj.license_url.startsWith('http') ? { license_url: obj.license_url.slice(0, 512) } : {}),
    ...(typeof obj.attribution_text === 'string' ? { attribution_text: obj.attribution_text.slice(0, 256) } : {}),
    analytics_allowed: isYouTube ? false : obj.analytics_allowed === true,
    ...(cleanAddedBy ? { jam_added_by: cleanAddedBy } : {}),
  };

  return { ok: true, track: sanitized };
}

function verifyHostToken(expected: string, candidate: unknown): boolean {
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readHostTokenFromRequest(request: FastifyRequest, body?: Record<string, unknown> | null): string | undefined {
  const headerToken = request.headers['x-jam-host-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = request.headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  if (body && typeof body.hostToken === 'string' && body.hostToken.trim()) {
    return body.hostToken.trim();
  }
  return undefined;
}

function isPrivateLanIpv4(ip: string): boolean {
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  const m = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

const VIRTUAL_IFACE_RE = /vethernet|wsl|docker|vmware|vbox|virtualbox|hyper-v|loopback|tailscale|zerotier/i;

export function detectLanIpv4(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): { lanIp: string | null; lanIps: string[] } {
  const candidates: Array<{ ip: string; score: number }> = [];
  const seen = new Set<string>();

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    const isVirtual = VIRTUAL_IFACE_RE.test(ifaceName);
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      const isV4 = entry.family === 'IPv4' || (entry as unknown as { family?: number }).family === 4;
      if (!isV4) continue;
      const ip = entry.address?.trim();
      if (!ip || seen.has(ip) || !isPrivateLanIpv4(ip)) continue;
      seen.add(ip);

      let score = isVirtual ? 0 : 100;
      if (ip.startsWith('192.168.')) score += 30;
      else if (ip.startsWith('10.')) score += 20;
      else score += 10;
      if (/wi-?fi|wlan|en0|eth/i.test(ifaceName)) score += 15;

      candidates.push({ ip, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const lanIps = candidates.map((c) => c.ip);
  return {
    lanIp: lanIps[0] ?? null,
    lanIps,
  };
}

function writeSseEvent(res: ServerResponse, event: string, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // Ignore broken pipe; close listener cleans up client
  }
}

export function registerJamRoutes(
  app: FastifyInstance,
  allowedOrigin: string,
  production: boolean,
): void {
  const rooms = new Map<string, JamRoomInternal>();

  const toSnapshot = (room: JamRoomInternal): JamRoomSnapshot => {
    const members = [...room.members.values()];
    const hostMember = room.members.get(room.hostParticipantId);
    return {
      code: room.code,
      hostParticipantId: room.hostParticipantId,
      hostName: hostMember?.displayName ?? 'Chủ phòng',
      track: room.track,
      playing: room.playing,
      basePositionSec: room.basePositionSec,
      serverTimeMs: room.serverTimeMs,
      upcoming: room.upcoming,
      allowGuestControl: room.allowGuestControl,
      members,
      createdAtMs: room.createdAtMs,
      updatedAtMs: room.updatedAtMs,
    };
  };

  const broadcastRoomEvent = (room: JamRoomInternal, event: string, payload: unknown): void => {
    for (const client of room.clients.values()) {
      writeSseEvent(client.res, event, payload);
    }
  };

  const closeClient = (room: JamRoomInternal, clientId: string, shouldEndStream = true): void => {
    const client = room.clients.get(clientId);
    if (!client) return;
    room.clients.delete(clientId);
    clearInterval(client.pingTimer);
    if (shouldEndStream && !client.res.writableEnded && !client.res.destroyed) {
      try {
        client.res.end();
      } catch {}
    }
    if (client.participantId) {
      const stillConnected = [...room.clients.values()].some((c) => c.participantId === client.participantId);
      const member = room.members.get(client.participantId);
      if (member && !stillConnected) {
        member.connected = false;
      }
    }
  };

  const destroyRoom = (code: string, reason: 'host_ended' | 'expired' | 'server_shutdown'): void => {
    const room = rooms.get(code);
    if (!room) return;
    rooms.delete(code);
    if (reason !== 'server_shutdown') {
      broadcastRoomEvent(room, 'room_ended', { code, reason });
    }
    for (const clientId of [...room.clients.keys()]) {
      closeClient(room, clientId, true);
    }
  };

  const sweepExpiredRooms = (): void => {
    const cutoff = Date.now() - JAM_ROOM_TTL_MS;
    for (const [code, room] of rooms.entries()) {
      if (room.updatedAtMs < cutoff) {
        destroyRoom(code, 'expired');
      }
    }
  };

  const sweepTimer = setInterval(sweepExpiredRooms, JAM_SWEEP_INTERVAL_MS);
  sweepTimer.unref();

  app.addHook('onClose', async () => {
    clearInterval(sweepTimer);
    for (const code of [...rooms.keys()]) {
      destroyRoom(code, 'server_shutdown');
    }
  });

  const generateUniqueRoomCode = (): string | null => {
    for (let attempt = 0; attempt < 64; attempt++) {
      const num = randomInt(100_000, 1_000_000);
      const digits = String(num);
      const code = `${digits.slice(0, 3)}-${digits.slice(3)}`;
      if (!rooms.has(code)) return code;
    }
    return null;
  };

  const getActiveRoom = (rawCode: unknown): JamRoomInternal | null => {
    const code = normalizeJamCode(rawCode);
    if (!code) return null;
    const room = rooms.get(code);
    if (!room) return null;
    if (Date.now() - room.updatedAtMs > JAM_ROOM_TTL_MS) {
      destroyRoom(code, 'expired');
      return null;
    }
    return room;
  };

  const allowReaction = (room: JamRoomInternal, bucketKey: string): boolean => {
    const now = Date.now();
    const existing = room.reactionBuckets.get(bucketKey);
    if (!existing) {
      room.reactionBuckets.set(bucketKey, { tokens: 5, lastRefillMs: now });
      return true;
    }
    const elapsedSec = Math.max(0, (now - existing.lastRefillMs) / 1000);
    const replenished = Math.min(6, existing.tokens + elapsedSec * 4);
    existing.lastRefillMs = now;
    if (replenished < 1) {
      existing.tokens = replenished;
      return false;
    }
    existing.tokens = replenished - 1;
    return true;
  };

  app.register(async (jam) => {
    jam.get('/api/jam/network-info', JAM_RATE_LIMIT, async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (production) {
        return reply.send({ lanIp: null, lanIps: [] });
      }
      return reply.send(detectLanIpv4());
    });

    jam.post('/api/jam', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      sweepExpiredRooms();
      if (rooms.size >= MAX_JAM_ROOMS) {
        return reply.code(503).send({ error: 'room_capacity_reached' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;

      let initialTrack: Track | null = null;
      if (body.track !== undefined && body.track !== null) {
        const parsedTrack = sanitizeJamTrack(body.track);
        if (!parsedTrack.ok) {
          return reply.code(400).send({ error: parsedTrack.error });
        }
        initialTrack = parsedTrack.track;
      }

      const initialUpcoming: JamQueuedTrack[] = [];
      if (Array.isArray(body.upcoming)) {
        for (const rawItem of body.upcoming.slice(0, 50)) {
          const parsedItem = sanitizeJamTrack(rawItem);
          if (parsedItem.ok) {
            initialUpcoming.push(parsedItem.track);
          } else if (parsedItem.error === 'local_track_unsupported') {
            return reply.code(400).send({ error: 'local_track_unsupported' });
          }
        }
      }

      const code = generateUniqueRoomCode();
      if (!code) {
        return reply.code(503).send({ error: 'room_capacity_reached' });
      }

      const now = Date.now();
      const hostToken = randomBytes(24).toString('base64url');
      const participantId = randomUUID();
      const hostName = cleanDisplayName(body.displayName, 'Chủ phòng');

      const hostMember: JamParticipant = {
        id: participantId,
        displayName: hostName,
        isHost: true,
        joinedAtMs: now,
        connected: false,
      };

      const room: JamRoomInternal = {
        code,
        hostToken,
        hostParticipantId: participantId,
        track: initialTrack,
        playing: Boolean(body.playing),
        basePositionSec: clampPositionSec(body.basePositionSec),
        serverTimeMs: now,
        upcoming: initialUpcoming,
        allowGuestControl: Boolean(body.allowGuestControl),
        members: new Map([[participantId, hostMember]]),
        clients: new Map(),
        reactionBuckets: new Map(),
        createdAtMs: now,
        updatedAtMs: now,
      };

      rooms.set(code, room);
      return reply.code(200).send({
        room: toSnapshot(room),
        hostToken,
        participantId,
      });
    });

    jam.get('/api/jam/:code', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }
      return reply.send({ room: toSnapshot(room) });
    });

    jam.post('/api/jam/:code/join', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const existingId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const now = Date.now();

      if (existingId && room.members.has(existingId)) {
        const existing = room.members.get(existingId)!;
        if (typeof body.displayName === 'string' && body.displayName.trim()) {
          existing.displayName = cleanDisplayName(body.displayName, existing.displayName);
        }
        room.updatedAtMs = now;
        const snap = toSnapshot(room);
        broadcastRoomEvent(room, 'member_joined', { room: snap, member: existing });
        return reply.send({ room: snap, participantId: existing.id });
      }

      if (room.members.size >= MAX_JAM_MEMBERS) {
        return reply.code(409).send({ error: 'room_full' });
      }

      const guestIndex = room.members.size;
      const participantId = randomUUID();
      const member: JamParticipant = {
        id: participantId,
        displayName: cleanDisplayName(body.displayName, `Thành viên ${guestIndex}`),
        isHost: false,
        joinedAtMs: now,
        connected: false,
      };

      room.members.set(participantId, member);
      room.updatedAtMs = now;

      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'member_joined', { room: snap, member });

      return reply.send({
        room: snap,
        participantId,
      });
    });

    jam.post('/api/jam/:code/sync', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateToken = readHostTokenFromRequest(request, body);
      if (!verifyHostToken(room.hostToken, candidateToken)) {
        return reply.code(403).send({ error: 'invalid_host_token' });
      }

      let nextTrack = room.track;
      if ('track' in body) {
        if (body.track === null) {
          nextTrack = null;
        } else {
          const parsed = sanitizeJamTrack(body.track);
          if (!parsed.ok) {
            return reply.code(400).send({ error: parsed.error });
          }
          nextTrack = parsed.track;
        }
      }

      let nextUpcoming = room.upcoming;
      if (Array.isArray(body.upcoming)) {
        const sanitizedList: JamQueuedTrack[] = [];
        for (const item of body.upcoming.slice(0, 50)) {
          const parsedItem = sanitizeJamTrack(item);
          if (!parsedItem.ok) {
            if (parsedItem.error === 'local_track_unsupported') {
              return reply.code(400).send({ error: 'local_track_unsupported' });
            }
            continue;
          }
          sanitizedList.push(parsedItem.track);
        }
        nextUpcoming = sanitizedList;
      }

      const now = Date.now();
      room.track = nextTrack;
      if (typeof body.playing === 'boolean') {
        room.playing = body.playing;
      }
      if (body.basePositionSec !== undefined) {
        room.basePositionSec = clampPositionSec(body.basePositionSec);
      }
      if (typeof body.allowGuestControl === 'boolean') {
        room.allowGuestControl = body.allowGuestControl;
      }
      room.serverTimeMs = now;
      room.updatedAtMs = now;
      room.upcoming = nextUpcoming;

      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'snapshot', { room: snap });

      return reply.send({ room: snap });
    });

    jam.post('/api/jam/:code/request', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const participantId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const member = participantId ? room.members.get(participantId) : undefined;
      if (!member) {
        return reply.code(403).send({ error: 'not_room_member' });
      }

      const kind = body.kind;
      const now = Date.now();

      if (kind === 'queue_add') {
        const parsedTrack = sanitizeJamTrack(body.track, member.displayName);
        if (!parsedTrack.ok) {
          return reply.code(400).send({ error: parsedTrack.error });
        }
        room.updatedAtMs = now;
        const payload: JamGuestRequestPayload = {
          requestId: randomUUID(),
          kind: 'queue_add',
          participantId: member.id,
          displayName: member.displayName,
          track: parsedTrack.track,
          createdAtMs: now,
        };
        broadcastRoomEvent(room, 'guest_request', payload);
        return reply.send({ ok: true, requestId: payload.requestId });
      }

      if (kind === 'playback_control') {
        if (!room.allowGuestControl && !member.isHost) {
          return reply.code(403).send({ error: 'guest_control_disabled' });
        }
        const action = body.action as JamPlaybackAction;
        if (!VALID_PLAYBACK_ACTIONS.has(action)) {
          return reply.code(400).send({ error: 'invalid_playback_action' });
        }
        room.updatedAtMs = now;
        const payload: JamGuestRequestPayload = {
          requestId: randomUUID(),
          kind: 'playback_control',
          participantId: member.id,
          displayName: member.displayName,
          action,
          ...(action === 'seek' ? { positionSec: clampPositionSec(body.positionSec) } : {}),
          createdAtMs: now,
        };
        broadcastRoomEvent(room, 'guest_request', payload);
        return reply.send({ ok: true, requestId: payload.requestId });
      }

      return reply.code(400).send({ error: 'invalid_request_kind' });
    });

    jam.post('/api/jam/:code/react', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const kind = body.kind as JamReactionKind;
      if (!VALID_REACTIONS.has(kind)) {
        return reply.code(400).send({ error: 'invalid_reaction' });
      }

      const participantId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const member = participantId ? room.members.get(participantId) : undefined;
      const bucketKey = member?.id ?? request.ip ?? 'anon';
      if (!allowReaction(room, bucketKey)) {
        return reply.code(429).send({ error: 'reaction_rate_limited' });
      }

      const now = Date.now();
      room.updatedAtMs = now;
      const payload: JamReactionPayload = {
        id: randomUUID(),
        kind,
        participantId: member?.id ?? null,
        displayName: member?.displayName ?? 'Khách',
        createdAtMs: now,
      };
      broadcastRoomEvent(room, 'reaction', payload);
      return reply.send({ ok: true, reaction: payload });
    });

    jam.post('/api/jam/:code/leave', JAM_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.send({ ok: true, ended: true });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateToken = readHostTokenFromRequest(request, body);
      if (candidateToken && verifyHostToken(room.hostToken, candidateToken)) {
        destroyRoom(room.code, 'host_ended');
        return reply.send({ ok: true, ended: true });
      }

      const participantId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      if (participantId && participantId !== room.hostParticipantId && room.members.has(participantId)) {
        room.members.delete(participantId);
        room.reactionBuckets.delete(participantId);
        for (const [cid, client] of [...room.clients.entries()]) {
          if (client.participantId === participantId) {
            closeClient(room, cid, true);
          }
        }
        room.updatedAtMs = Date.now();
        broadcastRoomEvent(room, 'member_left', {
          room: toSnapshot(room),
          participantId,
        });
      }

      return reply.send({ ok: true, ended: false });
    });

    jam.get('/api/jam/:code/events', JAM_RATE_LIMIT, async (request, reply) => {
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const { participantId: rawParticipantId } = request.query as { participantId?: unknown };
      const participantId = typeof rawParticipantId === 'string' && room.members.has(rawParticipantId.trim())
        ? rawParticipantId.trim()
        : null;

      if (participantId) {
        const member = room.members.get(participantId);
        if (member) member.connected = true;
      }

      const corsOrigin = resolveSafeCorsOrigin(request.headers.origin, allowedOrigin, production);
      reply.hijack();

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': corsOrigin,
        'Vary': 'Origin',
      });
      reply.raw.flushHeaders?.();

      const clientId = randomUUID();
      const pingTimer = setInterval(() => {
        if (!reply.raw.writableEnded && !reply.raw.destroyed) {
          try {
            reply.raw.write(': ping\n\n');
          } catch {}
        }
      }, SSE_HEARTBEAT_MS);
      pingTimer.unref();

      room.clients.set(clientId, {
        id: clientId,
        participantId,
        res: reply.raw,
        pingTimer,
      });
      room.updatedAtMs = Date.now();

      writeSseEvent(reply.raw, 'snapshot', { room: toSnapshot(room) });

      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        closeClient(room, clientId, false);
      };

      request.raw.on('close', cleanup);
      reply.raw.on('close', cleanup);
      reply.raw.on('error', cleanup);
    });
  });
}
