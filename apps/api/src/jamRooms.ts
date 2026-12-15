import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import os from 'node:os';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Track } from '@swmusic/contracts';
import {
  isAccountMutationAllowed,
  readAccountSession,
  type AccountQuery,
  type AccountUser,
} from './accounts';
import { ALLOWED_ARTWORK_HOSTS, resolveSafeCorsOrigin } from './artworkProxy';

export const MAX_JAM_ROOMS = 200;
export const MAX_JAM_MEMBERS = 16;
export const MAX_JAM_MEMBERS_PER_IP = 8;
export const MAX_PENDING_REQUESTS_PER_MEMBER = 2;
export const JAM_REQUEST_COOLDOWN_MS = 15_000;
export const JAM_ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const HOST_DISCONNECT_GRACE_MS = 8 * 60 * 1000; // 8 minutes
const JAM_SWEEP_INTERVAL_MS = 60_000;
const SSE_HEARTBEAT_MS = 15_000;
const STRICT_JAM_YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const JAM_CREATE_RATE_LIMIT = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } } as const;
const JAM_JOIN_RATE_LIMIT = { config: { rateLimit: { max: 24, timeWindow: '1 minute' } } } as const;
const JAM_ACTION_RATE_LIMIT = { config: { rateLimit: { max: 45, timeWindow: '1 minute' } } } as const;
const JAM_READ_SYNC_RATE_LIMIT = { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } } as const;

const MEMBER_TAG_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export type JamReactionKind = 'fire' | 'heart' | 'headphones' | 'sparkles';
const VALID_REACTIONS = new Set<JamReactionKind>(['fire', 'heart', 'headphones', 'sparkles']);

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

export interface JamReactionPayload {
  id: string;
  kind: JamReactionKind;
  participantId: string | null;
  displayName: string;
  createdAtMs: number;
}

interface JamMemberInternal extends JamParticipant {
  participantToken: string;
  ip: string;
  accountUserId: string | null;
}

interface SseClient {
  id: string;
  participantId: string | null;
  ip: string;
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
  hostAccountUserId: string | null;
  track: Track | null;
  playing: boolean;
  basePositionSec: number;
  serverTimeMs: number;
  upcoming: JamQueuedTrack[];
  pendingRequests: JamPendingTrackRequest[];
  members: Map<string, JamMemberInternal>;
  clients: Map<string, SseClient>;
  reactionBuckets: Map<string, ReactionBucket>;
  lastRequestAtMs: Map<string, number>;
  bannedIds: Set<string>;
  bannedUserIds: Set<string>;
  baseHue: number;
  nextHueSlot: number;
  hostDisconnectedSinceMs: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export function normalizeJamCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function cleanDisplayName(raw: unknown, fallback: string): string {
  const cleaned = sanitizeDisplayName(raw);
  return cleaned || fallback;
}

function cleanAddedByLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 56);
}

function generateUniqueMemberTag(existingMembers: Iterable<{ memberTag: string }>): string {
  const used = new Set<string>();
  for (const member of existingMembers) {
    used.add(member.memberTag);
  }
  for (let attempt = 0; attempt < 64; attempt++) {
    let chars = '';
    for (let i = 0; i < 4; i++) {
      chars += MEMBER_TAG_ALPHABET[randomInt(0, MEMBER_TAG_ALPHABET.length)];
    }
    const candidate = `#${chars}`;
    if (!used.has(candidate)) return candidate;
  }
  return `#${randomBytes(2).toString('hex').toUpperCase()}`;
}

function allocateAvatarHue(room: Pick<JamRoomInternal, 'baseHue' | 'nextHueSlot'>): number {
  const hue = (room.baseHue + room.nextHueSlot * 137) % 360;
  room.nextHueSlot += 1;
  return hue;
}

function toPublicParticipant(member: JamMemberInternal): JamParticipant {
  return {
    id: member.id,
    displayName: member.displayName,
    memberTag: member.memberTag,
    avatarHue: member.avatarHue,
    isHost: member.isHost,
    joinedAtMs: member.joinedAtMs,
    connected: member.connected,
  };
}

function resolveClientIp(request: FastifyRequest): string {
  return (request.ip || request.raw.socket?.remoteAddress || 'unknown').trim();
}

function countRoomMembersByIp(room: JamRoomInternal, ip: string, excludeParticipantId?: string): number {
  let count = 0;
  for (const member of room.members.values()) {
    if (excludeParticipantId && member.id === excludeParticipantId) continue;
    if (member.ip === ip) count += 1;
  }
  return count;
}

function countRoomClientsByIp(room: JamRoomInternal, ip: string): number {
  let count = 0;
  for (const client of room.clients.values()) {
    if (client.ip === ip) count += 1;
  }
  return count;
}

async function readOptionalJamUser(request: FastifyRequest, accountQuery?: AccountQuery): Promise<AccountUser | null> {
  if (!accountQuery) return null;
  try {
    return await readAccountSession(request, accountQuery);
  } catch {
    return null;
  }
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

function parseSafeHttpsUrl(raw: unknown, maxLen = 512): URL | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port !== '') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function matchesDomainOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function isAllowedJamArtworkHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (ALLOWED_ARTWORK_HOSTS.has(host) || host === 's.ytimg.com') return true;
  if (matchesDomainOrSubdomain(host, 'audius.co')) return true;
  if (matchesDomainOrSubdomain(host, 'jamendo.com')) return true;
  if (host.endsWith('.mzstatic.com')) return true;
  return false;
}

function isAllowedJamStreamUrl(raw: string): string | undefined | null {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\/music\/incompetech\/USUAN\d{7}\.mp3$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = parseSafeHttpsUrl(trimmed, 512);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    matchesDomainOrSubdomain(host, 'audius.co')
    || matchesDomainOrSubdomain(host, 'jamendo.com')
    || matchesDomainOrSubdomain(host, 'incompetech.com')
  ) {
    return parsed.href;
  }
  return null;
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

  const hasExplicitYtField = obj.youtube_id !== undefined && obj.youtube_id !== null && obj.youtube_id !== '';
  const explicitYtId = typeof obj.youtube_id === 'string' ? obj.youtube_id.trim() : '';
  if (hasExplicitYtField && !STRICT_JAM_YT_ID_RE.test(explicitYtId)) {
    return { ok: false, error: 'invalid_track' };
  }

  const isYouTube = obj.provider === 'youtube' || Boolean(explicitYtId) || id.startsWith('yt-');
  let ytId: string | undefined = explicitYtId || undefined;
  if (isYouTube && !ytId && id.startsWith('yt-')) {
    const derived = id.slice(3).trim();
    if (STRICT_JAM_YT_ID_RE.test(derived)) {
      ytId = derived;
    }
  }
  if (isYouTube && (!ytId || !STRICT_JAM_YT_ID_RE.test(ytId))) {
    return { ok: false, error: 'invalid_track' };
  }

  const provider = isYouTube
    ? ('youtube' as const)
    : obj.provider === 'audius' || obj.provider === 'jamendo' || obj.provider === 'incompetech'
      ? obj.provider
      : undefined;

  const durationNum = Number(obj.duration_ms ?? 0);
  const duration_ms = Number.isFinite(durationNum) && durationNum >= 0 ? Math.round(durationNum) : 0;

  const parsedSourceUrl = parseSafeHttpsUrl(obj.source_url, 512);
  const source_url = ytId
    ? `https://www.youtube.com/watch?v=${ytId}`
    : (parsedSourceUrl ? parsedSourceUrl.href : 'https://swmusic.local/track');

  const parsedArtworkUrl = parseSafeHttpsUrl(obj.artwork_url, 512);
  const artwork_url =
    parsedArtworkUrl && isAllowedJamArtworkHost(parsedArtworkUrl.hostname)
      ? parsedArtworkUrl.href
      : (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);

  let stream_url: string | undefined;
  if (!isYouTube && obj.stream_url !== undefined && obj.stream_url !== null && obj.stream_url !== '') {
    if (typeof obj.stream_url !== 'string') {
      return { ok: false, error: 'invalid_track' };
    }
    const checkedStream = isAllowedJamStreamUrl(obj.stream_url);
    if (checkedStream === null) {
      return { ok: false, error: 'invalid_track' };
    }
    stream_url = checkedStream;
  }

  const parsedLicenseUrl = parseSafeHttpsUrl(obj.license_url, 512);

  const cleanAddedBy = addedBy
    ? cleanAddedByLabel(addedBy)
    : (typeof obj.jam_added_by === 'string' ? cleanAddedByLabel(obj.jam_added_by) : '');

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
    ...(parsedLicenseUrl ? { license_url: parsedLicenseUrl.href } : {}),
    ...(typeof obj.attribution_text === 'string' ? { attribution_text: obj.attribution_text.slice(0, 256) } : {}),
    analytics_allowed: isYouTube ? false : obj.analytics_allowed === true,
    ...(cleanAddedBy ? { jam_added_by: cleanAddedBy } : {}),
  };

  return { ok: true, track: sanitized };
}

function verifySecretToken(expected: string, candidate: unknown): boolean {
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

function readParticipantTokenFromRequest(
  request: FastifyRequest,
  body?: Record<string, unknown> | null,
): string | undefined {
  const headerToken = request.headers['x-jam-participant-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  if (body && typeof body.participantToken === 'string' && body.participantToken.trim()) {
    return body.participantToken.trim();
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

const VIRTUAL_IFACE_RE =
  /vethernet|wsl|docker|br-|veth|vmware|vmnet|vbox|virtualbox|hyper-v|loopback|tailscale|zerotier|radmin|hamachi|wireguard|\bwg\d*\b|nordlynx|warp|proton|tun|tap|vpn/i;

export function detectLanIpv4(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): { lanIp: string | null; lanIps: string[] } {
  const candidates: Array<{ ip: string; score: number }> = [];
  const seen = new Set<string>();

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    if (VIRTUAL_IFACE_RE.test(ifaceName)) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      const isV4 = entry.family === 'IPv4' || (entry as unknown as { family?: number }).family === 4;
      if (!isV4) continue;
      const ip = entry.address?.trim();
      if (!ip || seen.has(ip) || !isPrivateLanIpv4(ip)) continue;
      seen.add(ip);

      let score = 100;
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
  accountQuery?: AccountQuery,
): void {
  const rooms = new Map<string, JamRoomInternal>();

  const toSnapshot = (room: JamRoomInternal): JamRoomSnapshot => {
    const members = [...room.members.values()].map(toPublicParticipant);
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
      pendingRequests: [...room.pendingRequests],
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

  const closeClient = (
    room: JamRoomInternal,
    clientId: string,
    shouldEndStream = true,
    emitPresenceSnapshot = true,
  ): void => {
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
      if (member && !stillConnected && member.connected) {
        const now = Date.now();
        member.connected = false;
        if (member.isHost) {
          room.hostDisconnectedSinceMs = now;
        }
        if (emitPresenceSnapshot && rooms.has(room.code)) {
          room.updatedAtMs = now;
          broadcastRoomEvent(room, 'snapshot', { room: toSnapshot(room) });
        }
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

  const isRoomExpired = (room: JamRoomInternal, now: number): boolean => {
    if (now - room.updatedAtMs > JAM_ROOM_TTL_MS) return true;
    if (room.hostDisconnectedSinceMs !== null && now - room.hostDisconnectedSinceMs > HOST_DISCONNECT_GRACE_MS) {
      return true;
    }
    return false;
  };

  const sweepExpiredRooms = (): void => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (isRoomExpired(room, now)) {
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
    if (isRoomExpired(room, Date.now())) {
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
    const cachedSessionUsers = new WeakMap<FastifyRequest, AccountUser | null>();
    const resolveJamSessionUser = async (request: FastifyRequest): Promise<AccountUser | null> => {
      if (cachedSessionUsers.has(request)) {
        return cachedSessionUsers.get(request) ?? null;
      }
      const user = await readOptionalJamUser(request, accountQuery);
      cachedSessionUsers.set(request, user);
      return user;
    };

    jam.addHook('onRequest', async (request, reply) => {
      if (request.method === 'POST' && !isAccountMutationAllowed(request, allowedOrigin)) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(403).send({ error: 'invalid_origin' });
      }
      if (process.env.REQUIRE_AUTH_FOR_MEDIA === 'true') {
        reply.header('Cache-Control', 'no-store');
        const sessionUser = await resolveJamSessionUser(request);
        if (!sessionUser) {
          return reply.code(401).send({ error: 'authentication_required' });
        }
      }
    });

    jam.get('/api/jam/network-info', JAM_READ_SYNC_RATE_LIMIT, async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (production) {
        return reply.send({ lanIp: null, lanIps: [] });
      }
      return reply.send(detectLanIpv4());
    });

    jam.post('/api/jam', JAM_CREATE_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const allowGuestHost = process.env.JAM_ALLOW_GUEST_HOST === 'true';
      const sessionUser = await resolveJamSessionUser(request);
      if (!allowGuestHost && !sessionUser) {
        return reply.code(401).send({ error: 'authentication_required' });
      }

      sweepExpiredRooms();
      if (sessionUser?.id) {
        for (const existingRoom of rooms.values()) {
          if (existingRoom.hostAccountUserId === sessionUser.id) {
            return reply.code(409).send({ error: 'host_room_limit_reached' });
          }
        }
      }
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
      const participantToken = randomBytes(24).toString('base64url');
      const participantId = randomUUID();
      const hostName = cleanDisplayName(body.displayName, sessionUser?.displayName || 'Chủ phòng');
      const baseHue = randomInt(0, 360);
      const clientIp = resolveClientIp(request);

      const hostMember: JamMemberInternal = {
        id: participantId,
        participantToken,
        displayName: hostName,
        memberTag: generateUniqueMemberTag([]),
        avatarHue: baseHue,
        isHost: true,
        joinedAtMs: now,
        connected: false,
        ip: clientIp,
        accountUserId: sessionUser?.id ?? null,
      };

      const room: JamRoomInternal = {
        code,
        hostToken,
        hostParticipantId: participantId,
        hostAccountUserId: sessionUser?.id ?? null,
        track: initialTrack,
        playing: Boolean(body.playing),
        basePositionSec: clampPositionSec(body.basePositionSec),
        serverTimeMs: now,
        upcoming: initialUpcoming,
        pendingRequests: [],
        members: new Map([[participantId, hostMember]]),
        clients: new Map(),
        reactionBuckets: new Map(),
        lastRequestAtMs: new Map(),
        bannedIds: new Set(),
        bannedUserIds: new Set(),
        baseHue,
        nextHueSlot: 1,
        hostDisconnectedSinceMs: now,
        createdAtMs: now,
        updatedAtMs: now,
      };

      rooms.set(code, room);
      return reply.code(200).send({
        room: toSnapshot(room),
        hostToken,
        participantId,
        participantToken,
      });
    });

    jam.get('/api/jam/:code', JAM_READ_SYNC_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }
      return reply.send({ room: toSnapshot(room) });
    });

    jam.post('/api/jam/:code/join', JAM_JOIN_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const existingId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const sessionUser = await resolveJamSessionUser(request);

      if (
        (existingId && room.bannedIds.has(existingId))
        || (sessionUser?.id && room.bannedUserIds.has(sessionUser.id))
      ) {
        return reply.code(403).send({ error: 'room_banned' });
      }

      const cleanedName = sanitizeDisplayName(body.displayName);
      if (!cleanedName) {
        return reply.code(400).send({ error: 'display_name_required' });
      }

      const clientIp = resolveClientIp(request);
      const now = Date.now();

      // 1. Reconnect existing sessionStorage participantId slot (requires matching participantToken)
      if (existingId && room.members.has(existingId)) {
        const existing = room.members.get(existingId)!;
        const candidateParticipantToken = readParticipantTokenFromRequest(request, body);
        if (!verifySecretToken(existing.participantToken, candidateParticipantToken)) {
          return reply.code(403).send({ error: 'invalid_participant_token' });
        }
        if (
          existing.ip !== clientIp
          && countRoomMembersByIp(room, clientIp, existing.id) >= MAX_JAM_MEMBERS_PER_IP
        ) {
          return reply.code(429).send({ error: 'ip_member_limit_reached' });
        }
        existing.displayName = cleanedName;
        existing.ip = clientIp;
        if (sessionUser?.id && !existing.accountUserId) {
          existing.accountUserId = sessionUser.id;
        }
        room.updatedAtMs = now;
        const snap = toSnapshot(room);
        broadcastRoomEvent(room, 'member_joined', { room: snap, member: toPublicParticipant(existing) });
        return reply.send({
          room: snap,
          participantId: existing.id,
          participantToken: existing.participantToken,
        });
      }

      // 2. Logged-in user: merge into existing disconnected non-Host slot sharing the same accountUserId
      if (sessionUser?.id) {
        let matchedAccountMember: JamMemberInternal | undefined;
        for (const member of room.members.values()) {
          if (!member.isHost && member.accountUserId === sessionUser.id && !member.connected) {
            matchedAccountMember = member;
            break;
          }
        }
        if (matchedAccountMember) {
          if (
            matchedAccountMember.ip !== clientIp
            && countRoomMembersByIp(room, clientIp, matchedAccountMember.id) >= MAX_JAM_MEMBERS_PER_IP
          ) {
            return reply.code(429).send({ error: 'ip_member_limit_reached' });
          }
          matchedAccountMember.displayName = cleanedName;
          matchedAccountMember.ip = clientIp;
          matchedAccountMember.participantToken = randomBytes(24).toString('base64url');
          matchedAccountMember.connected = [...room.clients.values()].some(
            (c) => c.participantId === matchedAccountMember!.id,
          );
          room.updatedAtMs = now;
          const snap = toSnapshot(room);
          broadcastRoomEvent(room, 'member_joined', {
            room: snap,
            member: toPublicParticipant(matchedAccountMember),
          });
          return reply.send({
            room: snap,
            participantId: matchedAccountMember.id,
            participantToken: matchedAccountMember.participantToken,
          });
        }
      }

      // 3. Enforce NAT-friendly per-IP cap (8 members / IP) and room cap (16 members)
      if (countRoomMembersByIp(room, clientIp) >= MAX_JAM_MEMBERS_PER_IP) {
        return reply.code(429).send({ error: 'ip_member_limit_reached' });
      }

      if (room.members.size >= MAX_JAM_MEMBERS) {
        return reply.code(409).send({ error: 'room_full' });
      }

      const participantId = randomUUID();
      const participantToken = randomBytes(24).toString('base64url');
      const member: JamMemberInternal = {
        id: participantId,
        participantToken,
        displayName: cleanedName,
        memberTag: generateUniqueMemberTag(room.members.values()),
        avatarHue: allocateAvatarHue(room),
        isHost: false,
        joinedAtMs: now,
        connected: false,
        ip: clientIp,
        accountUserId: sessionUser?.id ?? null,
      };

      room.members.set(participantId, member);
      room.updatedAtMs = now;

      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'member_joined', { room: snap, member: toPublicParticipant(member) });

      return reply.send({
        room: snap,
        participantId,
        participantToken,
      });
    });

    jam.post('/api/jam/:code/sync', JAM_READ_SYNC_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateToken = readHostTokenFromRequest(request, body);
      if (!verifySecretToken(room.hostToken, candidateToken)) {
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
      room.serverTimeMs = now;
      room.updatedAtMs = now;
      room.upcoming = nextUpcoming;

      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'snapshot', { room: snap });

      return reply.send({ room: snap });
    });

    jam.post('/api/jam/:code/request', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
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
      if (!verifySecretToken(member.participantToken, readParticipantTokenFromRequest(request, body))) {
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

      const kind = body.kind;
      if (kind === 'playback_control') {
        return reply.code(403).send({ error: 'guest_control_disabled' });
      }

      if (kind === 'queue_add') {
        const addedByLabel = `${member.displayName} ${member.memberTag}`;
        const parsedTrack = sanitizeJamTrack(body.track, addedByLabel);
        if (!parsedTrack.ok) {
          return reply.code(400).send({ error: parsedTrack.error });
        }

        const pendingCount = room.pendingRequests.filter((item) => item.participantId === member.id).length;
        if (pendingCount >= MAX_PENDING_REQUESTS_PER_MEMBER) {
          return reply.code(429).send({ error: 'pending_limit_reached' });
        }

        const now = Date.now();
        const cooldownKey = member.accountUserId ? `user:${member.accountUserId}` : member.id;
        const lastSentMs = Math.max(
          room.lastRequestAtMs.get(member.id) ?? 0,
          room.lastRequestAtMs.get(cooldownKey) ?? 0,
        );
        if (lastSentMs > 0 && now - lastSentMs < JAM_REQUEST_COOLDOWN_MS) {
          const retryAfterSec = Math.max(1, Math.ceil((JAM_REQUEST_COOLDOWN_MS - (now - lastSentMs)) / 1000));
          return reply.code(429).send({ error: 'request_cooldown', retryAfterSec });
        }

        const pendingItem: JamPendingTrackRequest = {
          requestId: randomUUID(),
          participantId: member.id,
          displayName: member.displayName,
          memberTag: member.memberTag,
          track: parsedTrack.track,
          createdAtMs: now,
        };

        room.pendingRequests.push(pendingItem);
        room.lastRequestAtMs.set(member.id, now);
        room.lastRequestAtMs.set(cooldownKey, now);
        room.updatedAtMs = now;

        const snap = toSnapshot(room);
        broadcastRoomEvent(room, 'snapshot', { room: snap });
        return reply.send({ ok: true, requestId: pendingItem.requestId, pendingRequest: pendingItem, room: snap });
      }

      if (kind === 'queue_withdraw') {
        const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
        if (!requestId) {
          return reply.code(400).send({ error: 'invalid_request_id' });
        }
        const idx = room.pendingRequests.findIndex(
          (item) => item.requestId === requestId && item.participantId === member.id,
        );
        if (idx === -1) {
          return reply.code(404).send({ error: 'request_not_found' });
        }
        room.pendingRequests.splice(idx, 1);
        room.updatedAtMs = Date.now();
        const snap = toSnapshot(room);
        broadcastRoomEvent(room, 'snapshot', { room: snap });
        return reply.send({ ok: true, withdrawnRequestId: requestId, room: snap });
      }

      return reply.code(400).send({ error: 'invalid_request_kind' });
    });

    jam.post('/api/jam/:code/withdraw', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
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
      if (!verifySecretToken(member.participantToken, readParticipantTokenFromRequest(request, body))) {
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
      if (!requestId) {
        return reply.code(400).send({ error: 'invalid_request_id' });
      }
      const idx = room.pendingRequests.findIndex(
        (item) => item.requestId === requestId && item.participantId === member.id,
      );
      if (idx === -1) {
        return reply.code(404).send({ error: 'request_not_found' });
      }

      room.pendingRequests.splice(idx, 1);
      room.updatedAtMs = Date.now();
      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'snapshot', { room: snap });
      return reply.send({ ok: true, withdrawnRequestId: requestId, room: snap });
    });

    jam.post('/api/jam/:code/moderate', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateToken = readHostTokenFromRequest(request, body);
      if (!verifySecretToken(room.hostToken, candidateToken)) {
        return reply.code(403).send({ error: 'invalid_host_token' });
      }

      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
      const decision = body.decision;
      if (!requestId || (decision !== 'approve' && decision !== 'reject')) {
        return reply.code(400).send({ error: 'invalid_moderation_payload' });
      }

      const idx = room.pendingRequests.findIndex((item) => item.requestId === requestId);
      if (idx === -1) {
        return reply.code(404).send({ error: 'request_not_found' });
      }

      const [removed] = room.pendingRequests.splice(idx, 1);
      room.updatedAtMs = Date.now();
      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'snapshot', { room: snap });

      return reply.send({
        ok: true,
        ...(decision === 'approve' ? { approvedTrack: removed.track } : {}),
        room: snap,
      });
    });

    jam.post('/api/jam/:code/kick', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateToken = readHostTokenFromRequest(request, body);
      if (!verifySecretToken(room.hostToken, candidateToken)) {
        return reply.code(403).send({ error: 'invalid_host_token' });
      }

      const targetParticipantId = typeof body.targetParticipantId === 'string' ? body.targetParticipantId.trim() : '';
      if (!targetParticipantId) {
        return reply.code(400).send({ error: 'invalid_target_participant' });
      }
      if (targetParticipantId === room.hostParticipantId) {
        return reply.code(400).send({ error: 'cannot_kick_host' });
      }

      const targetMember = room.members.get(targetParticipantId);
      if (!targetMember) {
        return reply.code(404).send({ error: 'member_not_found' });
      }

      room.members.delete(targetParticipantId);
      room.reactionBuckets.delete(targetParticipantId);
      room.lastRequestAtMs.delete(targetParticipantId);
      room.pendingRequests = room.pendingRequests.filter((item) => item.participantId !== targetParticipantId);
      room.bannedIds.add(targetParticipantId);
      const hostMember = room.members.get(room.hostParticipantId);
      if (targetMember.accountUserId && targetMember.accountUserId !== hostMember?.accountUserId) {
        room.bannedUserIds.add(targetMember.accountUserId);
      }

      for (const [cid, client] of [...room.clients.entries()]) {
        if (client.participantId === targetParticipantId) {
          writeSseEvent(client.res, 'member_kicked', {
            participantId: targetParticipantId,
            code: room.code,
          });
          closeClient(room, cid, true);
        }
      }

      room.updatedAtMs = Date.now();
      const snap = toSnapshot(room);
      broadcastRoomEvent(room, 'member_left', {
        room: snap,
        participantId: targetParticipantId,
      });
      broadcastRoomEvent(room, 'snapshot', { room: snap });

      return reply.send({ ok: true, kickedParticipantId: targetParticipantId, room: snap });
    });

    jam.post('/api/jam/:code/react', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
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
      if (!verifySecretToken(member.participantToken, readParticipantTokenFromRequest(request, body))) {
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

      const kind = body.kind as JamReactionKind;
      if (!VALID_REACTIONS.has(kind)) {
        return reply.code(400).send({ error: 'invalid_reaction' });
      }

      if (!allowReaction(room, member.id)) {
        return reply.code(429).send({ error: 'reaction_rate_limited' });
      }

      const now = Date.now();
      room.updatedAtMs = now;
      const payload: JamReactionPayload = {
        id: randomUUID(),
        kind,
        participantId: member.id,
        displayName: member.displayName,
        createdAtMs: now,
      };
      broadcastRoomEvent(room, 'reaction', payload);
      return reply.send({ ok: true, reaction: payload });
    });

    jam.post('/api/jam/:code/leave', JAM_ACTION_RATE_LIMIT, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        return reply.send({ ok: true, ended: true });
      }

      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const candidateHostToken = readHostTokenFromRequest(request, body);
      if (candidateHostToken && verifySecretToken(room.hostToken, candidateHostToken)) {
        destroyRoom(room.code, 'host_ended');
        return reply.send({ ok: true, ended: true });
      }

      const participantId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const member = participantId ? room.members.get(participantId) : undefined;
      if (!member) {
        return reply.code(403).send({ error: 'not_room_member' });
      }
      if (member.isHost) {
        return reply.code(403).send({ error: 'invalid_host_token' });
      }
      if (!verifySecretToken(member.participantToken, readParticipantTokenFromRequest(request, body))) {
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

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

      return reply.send({ ok: true, ended: false });
    });

    jam.get('/api/jam/:code/events', JAM_READ_SYNC_RATE_LIMIT, async (request, reply) => {
      const { code } = request.params as { code?: string };
      const room = getActiveRoom(code);
      if (!room) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(404).send({ error: 'room_not_found' });
      }

      const {
        participantId: rawParticipantId,
        token: rawToken,
        participantToken: rawParticipantToken,
      } = request.query as {
        participantId?: unknown;
        token?: unknown;
        participantToken?: unknown;
      };
      const requestedParticipantId = typeof rawParticipantId === 'string' ? rawParticipantId.trim() : '';
      const candidateToken =
        typeof rawToken === 'string' && rawToken.trim()
          ? rawToken.trim()
          : typeof rawParticipantToken === 'string' && rawParticipantToken.trim()
            ? rawParticipantToken.trim()
            : undefined;
      const sessionUser = await resolveJamSessionUser(request);
      const clientIp = resolveClientIp(request);

      if (requestedParticipantId && room.bannedIds.has(requestedParticipantId)) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(403).send({ error: 'room_banned' });
      }

      const requestedMember = requestedParticipantId ? room.members.get(requestedParticipantId) : undefined;
      const isMemberTokenValid = Boolean(
        requestedMember && verifySecretToken(requestedMember.participantToken, candidateToken),
      );
      const isHostAccountBypass = Boolean(isMemberTokenValid && requestedMember?.isHost);

      if (!isHostAccountBypass && sessionUser?.id && room.bannedUserIds.has(sessionUser.id)) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(403).send({ error: 'room_banned' });
      }

      if (!requestedParticipantId) {
        if (
          countRoomClientsByIp(room, clientIp) >= MAX_JAM_MEMBERS_PER_IP
          || countRoomMembersByIp(room, clientIp) >= MAX_JAM_MEMBERS_PER_IP
        ) {
          reply.header('Cache-Control', 'no-store');
          return reply.code(429).send({ error: 'ip_member_limit_reached' });
        }
        reply.header('Cache-Control', 'no-store');
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

      if (!requestedMember || !isMemberTokenValid) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(403).send({ error: 'invalid_participant_token' });
      }

      const participantId = requestedMember.id;
      for (const [cid, existingClient] of [...room.clients.entries()]) {
        if (existingClient.participantId === participantId) {
          closeClient(room, cid, true, false);
        }
      }

      if (countRoomClientsByIp(room, clientIp) >= MAX_JAM_MEMBERS_PER_IP) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(429).send({ error: 'ip_member_limit_reached' });
      }

      let becameConnected = false;
      if (!requestedMember.connected) becameConnected = true;
      requestedMember.connected = true;
      if (requestedMember.isHost) {
        room.hostDisconnectedSinceMs = null;
      }

      const corsOrigin = resolveSafeCorsOrigin(request.headers.origin, allowedOrigin, production);
      reply.hijack();

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        ...(production && request.protocol === 'https'
          ? { 'Strict-Transport-Security': 'max-age=31536000' }
          : {}),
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
        ip: clientIp,
        res: reply.raw,
        pingTimer,
      });
      room.updatedAtMs = Date.now();

      const snap = toSnapshot(room);
      writeSseEvent(reply.raw, 'snapshot', { room: snap });
      if (becameConnected) {
        for (const [cid, otherClient] of room.clients.entries()) {
          if (cid !== clientId) {
            writeSseEvent(otherClient.res, 'snapshot', { room: snap });
          }
        }
      }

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
