import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Fastify, {type FastifyReply, type FastifyRequest} from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import {registerAccountRoutes, readAccountSession, isAccountMutationAllowed, type PasswordResetMailer} from './accounts';
import {expectedTelemetryAccount, isLocalTelemetryRequest, prepareAccountTelemetry, readTelemetryKey, telemetryDevEnabled, telemetryPolicyVersion} from './telemetryPrivacy';
import {getLicensePolicies} from './licensePolicy';
import {
  batchSchema,
  maxYouTubeInputLength,
  parseYouTubeUrl,
  youtubeVideoIdFromUrl,
  youtubeVideoIdPattern,
  resolveOfficialYouTubeId,
  cleanTrackTitle,
  isMusicTrackCandidate,
  parseDurationSec,
  type ListeningEvent,
  type SearchResults,
  type Track,
  type TrackAvailability
} from '@swmusic/contracts';
import {getJamendoTrack, searchItunes, searchJamendo} from './musicCatalog';
import {getCuratedShelves, getReviewedProviders, getReviewedTrack, parseProviderTrackId, reviewOnlineTracks, searchBundledCatalog, toReviewedTrack} from './reviewedCatalog';
import {registerFavoriteRoutes} from './accountFavorites';
import {registerAccountPlaylistRoutes} from './accountPlaylists';
import {registerArtworkProxyRoutes} from './artworkProxy';
import {registerJamRoutes} from './jamRooms';
import {analyticsAdminIds, isAllowedWebOrigin, isLocalPeer, trustedProxyAddresses} from './runtimeConfig';

const discoveryGenres = new Set(['Electronic', 'Hip-Hop/Rap', 'Pop', 'Rock', 'Jazz', 'Ambient', 'R&B/Soul']);
const listenDataOrigins = new Set(['public_dataset', 'synthetic', 'synthetic_fixture', 'unknown']);
const playbackDataOrigins = new Set([...listenDataOrigins, 'real_beta', 'internal_dogfood']);

export type StampedEvent = Omit<ListeningEvent, 'user_id'> & {user_id: string | null};

export interface EventStore {
  ping(): Promise<void | 'schema_incomplete'>;
  insert(events:StampedEvent[] | ListeningEvent[]):Promise<number>;
  query?(sql:string, params?:any[]):Promise<{rows:any[]}>;
}
type OnlineAlbumResult = {
  id: string;
  title: string;
  artist: string;
  artwork_url: string | null;
  track_count?: number;
  source_url: string;
};

function extractYtText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) {
    return node.runs.map((r: any) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

function extractYtThumbnail(node: any): string | null {
  if (!node || typeof node !== 'object') return null;
  const list = Array.isArray(node.thumbnails)
    ? node.thumbnails
    : Array.isArray(node.sources)
      ? node.sources
      : null;
  if (list && list.length > 0) {
    const candidate = list[list.length - 1]?.url ?? list[0]?.url;
    if (typeof candidate === 'string' && candidate.startsWith('http')) {
      return candidate;
    }
  }
  return null;
}

const SPONSORBLOCK_CACHE_MAX = 500;
const SPONSORBLOCK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STRICT_YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const YT_SEARCH_CACHE_MAX = 200;
const YT_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const LICENSE_POLICY_CACHE_TTL_MS = 60_000;
const CATALOG_FUNNEL_CACHE_TTL_MS = 60_000;
function resolveDefaultReportsDir(): string {
  if (import.meta.url.startsWith('file:')) {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const fromSrc = path.resolve(here, '../../../reports');
    if (existsSync(fromSrc)) return fromSrc;
    const fromDist = path.resolve(here, '../../../../reports');
    if (existsSync(fromDist)) return fromDist;
    return fromSrc;
  }
  return path.resolve('reports');
}
const DEFAULT_REPORTS_DIR = resolveDefaultReportsDir();

const ARTIST_RADAR_CACHE_MAX = 200;
const ARTIST_RADAR_CACHE_TTL_MS = 20 * 60 * 1000;
const ARTIST_RADAR_MIN_SEC = 65;
const ARTIST_RADAR_MAX_SEC = 420;
const ARTIST_RADAR_JUNK_RE =
  /\b(?:cover|karaoke|mashup|nonstop|sped\s*up|speed\s*up|slowed|reverb|nightcore|1\s*hour|1\s*hr|10\s*hours?|shorts?|teaser|trailer|reaction|review|behind\s*the\s*scenes|making\s*of|interview|podcast|full\s*album|beat\s*chuan|beat\s*co\s*be|guitar\s*cover|piano\s*cover|acoustic\s*cover|nhac\s*khong\s*loi|1\s*gio)\b|lien\s*khuc|tuyen\s*tap|nhac\s*che/i;

function normalizeRadarText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isRadarJunkCandidate(rawTitle: string, channel: string): boolean {
  if (/#shorts/i.test(rawTitle)) return true;
  const normTitle = normalizeRadarText(rawTitle);
  const normChannel = normalizeRadarText(channel);
  return ARTIST_RADAR_JUNK_RE.test(normTitle) || ARTIST_RADAR_JUNK_RE.test(normChannel);
}

function matchesRadarTargetArtist(rawTitle: string, channel: string, targetArtist: string): boolean {
  const normTarget = normalizeRadarText(targetArtist);
  if (!normTarget) return false;
  const normChannel = normalizeRadarText(channel);
  const normTitle = normalizeRadarText(rawTitle);
  const haystack = ` ${normChannel} ${normTitle} `;
  if (haystack.includes(` ${normTarget} `)) return true;
  const compactTarget = normTarget.replace(/\s+/g, '');
  if (compactTarget.length >= 4) {
    const compactChannel = normChannel.replace(/\s+/g, '');
    const compactTitle = normTitle.replace(/\s+/g, '');
    if (compactChannel.includes(compactTarget) || compactTitle.includes(compactTarget)) {
      return true;
    }
  }
  return false;
}

function cleanRadarTrackTitle(rawTitle: string, cleanChannel: string, targetArtist: string): string {
  let cleaned = cleanTrackTitle(rawTitle, cleanChannel || targetArtist);
  const normArtist = normalizeRadarText(targetArtist);
  if (normArtist) {
    const sepMatch = /^(.+?)\s*[-–—|]\s*(.+)$/.exec(cleaned);
    if (sepMatch) {
      const left = normalizeRadarText(sepMatch[1]);
      if (left === normArtist || (normArtist.length >= 4 && left.includes(normArtist))) {
        const right = sepMatch[2].trim();
        if (right.length >= 2) cleaned = right;
      }
    }
  }
  return cleaned.trim() || rawTitle.trim();
}

function parseYtInitialDataFromHtml(html: string): any {
  const ytMatch =
    /ytInitialData\s*=\s*(\{[\s\S]+?\});\s*(?:var\s|<\/script>)/.exec(html) ||
    /var\s+ytInitialData\s*=\s*(\{[\s\S]+?\});/.exec(html);
  if (ytMatch) {
    try {
      return JSON.parse(ytMatch[1]);
    } catch {}
  }
  const startIdx = html.indexOf('var ytInitialData = ');
  if (startIdx !== -1) {
    const endIdx = html.indexOf(';</script>', startIdx);
    if (endIdx !== -1) {
      try {
        return JSON.parse(html.slice(startIdx + 'var ytInitialData = '.length, endIdx));
      } catch {}
    }
  }
  return null;
}

function buildArtistRadarQuery(artist: string, variantBucket: number): string {
  if (variantBucket === 1) return `${artist} mới nhất official audio`;
  if (variantBucket === 2) return `${artist} official audio`;
  return `${artist} official audio new`;
}

type RawSearchSignal = {
  rawTitle: string;
  channel: string;
  description: string;
  durationSec: number;
};

function rankYouTubeSearchTracks(
  tracks: Track[],
  rawSignals: ReadonlyMap<string, RawSearchSignal>,
): Track[] {
  if (tracks.length <= 1) return tracks;

  const normalizeKey = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const isStudioAudio = (track: Track): boolean => {
    const sig = rawSignals.get(track.youtube_id ?? '');
    const rawTitle = sig?.rawTitle ?? track.title;
    const channel = sig?.channel ?? track.attribution_text ?? track.artist;
    const desc = sig?.description ?? '';
    return (
      /-\s*Topic$/i.test(channel.trim())
      || /\b(?:official\s+audio|audio\s+official)\b/i.test(rawTitle)
      || /Provided to YouTube by/i.test(`${rawTitle} ${channel} ${desc}`)
    );
  };

  const cleanAudioTitleKeys = new Set<string>();
  for (const t of tracks) {
    if (isStudioAudio(t)) {
      const k = normalizeKey(t.title);
      if (k) cleanAudioTitleKeys.add(k);
    }
  }

  const scored = tracks.map((track, index) => {
    const sig = rawSignals.get(track.youtube_id ?? '');
    const rawTitle = sig?.rawTitle ?? track.title;
    const channel = sig?.channel ?? track.attribution_text ?? track.artist;
    const desc = sig?.description ?? '';
    const durationSec = sig?.durationSec ?? Math.round((track.duration_ms || 0) / 1000);

    if (/karaoke|beat\s*có\s*bè/i.test(rawTitle) || /karaoke|beat\s*có\s*bè/i.test(track.title)) {
      return { track, index, score: -100 };
    }

    let score = 0;
    if (/-\s*Topic$/i.test(channel.trim())) {
      score += 40;
    }
    if (
      /\b(?:official\s+audio|audio\s+official)\b/i.test(rawTitle)
      || /Provided to YouTube by/i.test(`${rawTitle} ${channel} ${desc}`)
    ) {
      score += 32;
    }

    const isMv = /\b(?:official\s+music\s+video|music\s+video|m\/v|mv)\b/i.test(rawTitle);
    if (isMv) {
      const hasAudioSibling = cleanAudioTitleKeys.has(normalizeKey(track.title));
      if (hasAudioSibling) score -= 14;
      if (durationSec >= 330) score -= 8;
      if (!hasAudioSibling && durationSec < 330) score -= 2;
    }

    return { track, index, score };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.map((entry) => entry.track);
}

function normalizeSponsorBlockSegments(payload: unknown, targetVideoId: string): [number, number][] {
  if (!Array.isArray(payload)) return [];
  const rawPairs: [number, number][] = [];

  for (const entry of payload) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as {
      videoID?: unknown;
      segments?: unknown;
      segment?: unknown;
      category?: unknown;
    };
    if (rec.videoID !== targetVideoId) continue;

    if (Array.isArray(rec.segments)) {
      for (const segItem of rec.segments) {
        if (!segItem || typeof segItem !== 'object') continue;
        const sRec = segItem as { segment?: unknown; category?: unknown };
        if (sRec.category && sRec.category !== 'music_offtopic') continue;
        if (Array.isArray(sRec.segment) && sRec.segment.length >= 2) {
          const start = Number(sRec.segment[0]);
          const end = Number(sRec.segment[1]);
          if (Number.isFinite(start) && Number.isFinite(end)) {
            const cleanStart = Math.max(0, Math.round(start * 100) / 100);
            const cleanEnd = Math.round(end * 100) / 100;
            if (cleanEnd > cleanStart + 1.5) {
              rawPairs.push([cleanStart, cleanEnd]);
            }
          }
        }
      }
    } else if (Array.isArray(rec.segment) && rec.segment.length >= 2) {
      if (rec.category && rec.category !== 'music_offtopic') continue;
      const start = Number(rec.segment[0]);
      const end = Number(rec.segment[1]);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const cleanStart = Math.max(0, Math.round(start * 100) / 100);
        const cleanEnd = Math.round(end * 100) / 100;
        if (cleanEnd > cleanStart + 1.5) {
          rawPairs.push([cleanStart, cleanEnd]);
        }
      }
    }
  }

  if (rawPairs.length <= 1) return rawPairs;
  rawPairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [rawPairs[0]];
  for (let i = 1; i < rawPairs.length; i++) {
    const [curStart, curEnd] = rawPairs[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1] + 0.5) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }
  return merged;
}

export function createApp(
  store:EventStore,
  fetcher:typeof fetch=fetch,
  options?: {reportsDir?: string; sendResetMail?: PasswordResetMailer},
) {
  const sponsorBlockCache = new Map<string, { segments: [number, number][]; expiresAt: number }>();
  const artistRadarCache = new Map<string, { items: Track[]; expiresAt: number }>();
  const youtubeSearchCache = new Map<string, { items: Track[]; albums: OnlineAlbumResult[]; expiresAt: number }>();
  let licensePolicyCache: { policies: Awaited<ReturnType<typeof getLicensePolicies>>; expiresAt: number } | null = null;
  let catalogFunnelCache: { payload: { funnel: unknown; catalog_health: unknown }; expiresAt: number } | null = null;
  const reportsDir = options?.reportsDir ?? process.env.SWMUSIC_REPORTS_DIR ?? DEFAULT_REPORTS_DIR;
  const production = process.env.NODE_ENV === 'production';
  const app=Fastify({logger:false,bodyLimit:256*1024,trustProxy:trustedProxyAddresses()});
  const allowedOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
  const analyticsAdmins = analyticsAdminIds();

  const requireAnalyticsAccess = async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    if (!production && isLocalPeer(request.raw.socket.remoteAddress) && isLocalPeer(request.ip) &&
        (!request.headers.origin || isAllowedWebOrigin(request.headers.origin, allowedOrigin, false))) return;
    if (analyticsAdmins.size && store.query) {
      try {
        const user = await readAccountSession(request, store.query);
        if (user && analyticsAdmins.has(user.id.toLowerCase())) return;
      } catch {
        return reply.code(503).send({error: 'Analytics authorization unavailable'});
      }
    }
    return reply.code(403).send({error: 'Analytics access restricted'});
  };

  const requireMediaAccess = async (request: FastifyRequest, reply: FastifyReply) => {
    if (process.env.REQUIRE_AUTH_FOR_MEDIA !== 'true') return;
    reply.header('Cache-Control', 'no-store');
    if (!store.query) {
      return reply.code(401).send({error: 'authentication_required'});
    }
    let user = null;
    try {
      user = await readAccountSession(request, store.query);
    } catch {
      return reply.code(503).send({error: 'account_storage_unavailable'});
    }
    if (!user) {
      return reply.code(401).send({error: 'authentication_required'});
    }
  };

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });
  app.register(cors, {
    origin: (origin, cb) => cb(null, isAllowedWebOrigin(origin, allowedOrigin, production))
  });
  app.register(rateLimit,{max:60,timeWindow:'1 minute'});
  app.register(async (auth) => registerAccountRoutes(auth, store.query, allowedOrigin, options?.sendResetMail));
  app.get('/api/health',async()=>({status:'ok',service:'swmusic-api'}));
  app.register(async (proxy) => registerArtworkProxyRoutes(proxy, fetcher, allowedOrigin, production));
  registerJamRoutes(app, allowedOrigin, production, store.query);

  // Register these routes after the rate-limit plugin has attached its onRoute hook.
  app.register(async (limited) => {
    await limited.register(async (favorites) => registerFavoriteRoutes(favorites, store.query, allowedOrigin));
    await limited.register(async (playlists) => registerAccountPlaylistRoutes(playlists, store.query, allowedOrigin));
    limited.get('/api/ready', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_req, reply) => {
      try {
        if (await store.ping() === 'schema_incomplete') {
          return reply.code(503).send({database: 'unavailable', reason: 'schema_incomplete'});
        }
        return {database: 'ready'};
      } catch {
        return reply.code(503).send({database: 'unavailable'});
      }
    });
    limited.get('/api/tracks/curated', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      try {
        if (!store.query) return reply.code(503).send({error: 'Reviewed catalog unavailable'});
        return {shelves: await getCuratedShelves(store.query)};
      } catch {
        return reply.code(503).send({error: 'Reviewed catalog unavailable'});
      }
    });

    limited.get('/api/tracks/daily-mixes', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const vietnamOffsetMs = 7 * 60 * 60 * 1000;
      const localMidnight = new Date(Date.now() + vietnamOffsetMs);
      localMidnight.setUTCHours(0, 0, 0, 0);
      const tomorrow = new Date(localMidnight);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

      return reply.send({
        date: localMidnight.toISOString().slice(0, 10),
        refreshed_at: new Date(localMidnight.getTime() - vietnamOffsetMs).toISOString(),
        next_refresh_at: new Date(tomorrow.getTime() - vietnamOffsetMs).toISOString(),
        status: 'active',
        cadence: 'daily_midnight_vietnam'
      });
    });

    limited.get('/api/tracks/availability', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const {provider, id} = request.query as {provider?: unknown; id?: unknown};
      if ((provider !== 'audius' && provider !== 'jamendo' && provider !== 'incompetech') || typeof id !== 'string') {
        return reply.code(400).send({error: 'Invalid track identity'});
      }
      const rawId = parseProviderTrackId(provider, id);
      if (!rawId) return reply.code(400).send({error: 'Invalid track identity'});
      try {
        if (!store.query) return reply.code(503).send({error: 'Reviewed catalog unavailable'});
        const track = await getReviewedTrack(store.query, provider, rawId);
        if (!track?.stream_url) return reply.code(404).send({error: 'Track unavailable'});
        if (provider === 'jamendo') {
          const clientId = process.env.JAMENDO_CLIENT_ID?.trim();
          if (!clientId) return reply.code(503).send({error: 'Jamendo unavailable'});
          const liveTrack = await getJamendoTrack(fetcher, rawId, clientId).catch(() => undefined);
          if (liveTrack === undefined) return reply.code(502).send({error: 'Jamendo unavailable'});
          if (!liveTrack?.stream_url || liveTrack.license_url?.replace(/\/$/, '') !== track.license_url?.replace(/\/$/, '')) {
            return reply.code(404).send({error: 'Track unavailable'});
          }
          track.stream_url = liveTrack.stream_url;
        }
        const availability: TrackAvailability = {track, stream_url: track.stream_url, analytics_allowed: track.analytics_allowed === true};
        return availability;
      } catch {
        return reply.code(503).send({error: 'Reviewed catalog unavailable'});
      }
    });
    // Resolve metadata for an external YouTube link.
    limited.get('/api/youtube/resolve', {onRequest: requireMediaAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const {url, q} = request.query as {url?: unknown; q?: unknown};
      const candidate = url ?? q;
      if (typeof candidate !== 'string' || !candidate.trim()) {
        return reply.code(400).send({ok: false, error: 'Thiếu đường dẫn hoặc truy vấn YouTube.'});
      }
      if (candidate.length > maxYouTubeInputLength) {
        return reply.code(400).send({ok: false, error: 'Đường dẫn YouTube quá dài.'});
      }

      const input = candidate.trim().replace(/^(?:!play|\/play|!p|\/p)\s+/i, '');
      const parsed = parseYouTubeUrl(input);
      const rawVideoId = youtubeVideoIdPattern.test(input) ? input : parsed && youtubeVideoIdFromUrl(parsed);
      const videoId = rawVideoId ? resolveOfficialYouTubeId(rawVideoId) : null;

      if (!videoId) {
        return reply.code(400).send({
          ok: false,
          error: 'Không tìm thấy ID video YouTube hợp lệ. Vui lòng dán link YouTube (youtube.com, youtu.be, shorts).'
        });
      }

      try {
        const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`;
        const res = await fetcher(oembedUrl, {signal: AbortSignal.timeout(4500), redirect: 'error'});
        if (!res.ok) {
          return reply.code(404).send({
            ok: false,
            error: 'Video YouTube này không tồn tại hoặc đã bị gỡ bỏ / đặt ở chế độ riêng tư.'
          });
        }

        const data = await res.json() as {title?: unknown; author_name?: unknown} | null;
        const title = typeof data?.title === 'string' ? data.title.trim().slice(0, 512) : '';
        const author = typeof data?.author_name === 'string' ? data.author_name.trim().slice(0, 256) : '';

        let rawTitle = title || 'Video YouTube';
        let artist = author || 'YouTube';

        rawTitle = rawTitle
          .replace(/\s*(\(|\[)(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|audio|mv|mv\s+hd|m\/v|audio\s+visualizer)(\)|\])/gi, '')
          .replace(/\s*\|\s*Official\s+Music\s+Video/gi, '')
          .trim();

        const separator = rawTitle.indexOf(' - ');
        const prefix = rawTitle.slice(0, Math.max(0, separator)).trim();
        const channelName = artist.replace(/\s+official$/i, '').trim();
        if (separator > 0 && prefix.toLocaleLowerCase('vi') === channelName.toLocaleLowerCase('vi')) {
          artist = prefix;
          rawTitle = rawTitle.slice(separator + 3).trim();
        }

        const track: Track = {
          id: `yt-${videoId}`,
          provider: 'youtube',
          youtube_id: videoId,
          title: rawTitle,
          artist,
          album: 'YouTube',
          duration_ms: 0,
          source_url: `https://www.youtube.com/watch?v=${videoId}`,
          artwork_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          streamable: false,
          embeddable: true,
          license_type: 'Standard YouTube License',
          attribution_text: author || undefined,
          analytics_allowed: false
        };

        return reply.send({ok: true, track});
      } catch {
        return reply.code(502).send({ok: false, error: 'Không thể kết nối đến máy chủ YouTube.'});
      }
    });

    // Privacy-preserving SponsorBlock k-anonymity proxy (SHA-256 4-hex prefix)
    limited.get('/api/youtube/skip-segments', {onRequest: requireMediaAccess, config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const {videoId: rawVideoId} = request.query as {videoId?: unknown};
      if (typeof rawVideoId !== 'string' || !STRICT_YT_ID_RE.test(rawVideoId.trim())) {
        return reply.code(400).send({ok: false, error: 'Invalid videoId'});
      }
      const videoId = rawVideoId.trim();
      const now = Date.now();
      const cached = sponsorBlockCache.get(videoId);
      if (cached) {
        if (cached.expiresAt > now) {
          sponsorBlockCache.delete(videoId);
          sponsorBlockCache.set(videoId, cached);
          return reply.code(200).send({ok: true, segments: cached.segments});
        }
        sponsorBlockCache.delete(videoId);
      }

      const saveCache = (segments: [number, number][]) => {
        if (sponsorBlockCache.size >= SPONSORBLOCK_CACHE_MAX) {
          const oldestKey = sponsorBlockCache.keys().next().value;
          if (oldestKey !== undefined) sponsorBlockCache.delete(oldestKey);
        }
        sponsorBlockCache.set(videoId, {
          segments,
          expiresAt: Date.now() + SPONSORBLOCK_CACHE_TTL_MS,
        });
      };

      try {
        const prefix = createHash('sha256').update(videoId).digest('hex').slice(0, 4);
        const sbUrl = `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${encodeURIComponent('["music_offtopic"]')}`;
        const sbRes = await fetcher(sbUrl, {
          signal: AbortSignal.timeout(2500),
          redirect: 'error',
        });
        if (!sbRes.ok) {
          if (sbRes.status === 404) {
            saveCache([]);
          }
          return reply.code(200).send({ok: true, segments: []});
        }
        const payload = await sbRes.json();
        const segments = normalizeSponsorBlockSegments(payload, videoId);
        saveCache(segments);
        return reply.code(200).send({ok: true, segments});
      } catch {
        return reply.code(200).send({ok: true, segments: []});
      }
    });

    // Search YouTube Music API for official tracks
    limited.get('/api/youtube/search', {onRequest: requireMediaAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const {q, fallback} = request.query as {q?: unknown; fallback?: unknown};
      if (typeof q !== 'string' || !q.trim()) {
        return reply.code(400).send({ok: false, error: 'Thiếu từ khóa tìm kiếm.'});
      }
      const query = q.trim().slice(0, 120);
      const apiKey = process.env.YOUTUBE_DATA_API_KEY;
      const regionCode = process.env.YOUTUBE_REGION_CODE || 'VN';
      const isFallbackEnabled = fallback === 'true' || fallback === '1';
      const normalizedQueryKey = query.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ');
      const ytSearchCacheKey = `${apiKey ? `api:${regionCode}` : `fb:${isFallbackEnabled ? '1' : '0'}`}::${normalizedQueryKey}`;

      const cachedSearch = youtubeSearchCache.get(ytSearchCacheKey);
      if (cachedSearch) {
        if (cachedSearch.expiresAt > Date.now()) {
          youtubeSearchCache.delete(ytSearchCacheKey);
          youtubeSearchCache.set(ytSearchCacheKey, cachedSearch);
          return reply.send({
            ok: true,
            items: cachedSearch.items,
            albums: cachedSearch.albums,
            providerStatus: 'ready',
          });
        }
        youtubeSearchCache.delete(ytSearchCacheKey);
      }

      const saveYtSearchCache = (items: Track[], albums: OnlineAlbumResult[]) => {
        if (!youtubeSearchCache.has(ytSearchCacheKey) && youtubeSearchCache.size >= YT_SEARCH_CACHE_MAX) {
          const oldestKey = youtubeSearchCache.keys().next().value;
          if (oldestKey !== undefined) youtubeSearchCache.delete(oldestKey);
        }
        youtubeSearchCache.delete(ytSearchCacheKey);
        youtubeSearchCache.set(ytSearchCacheKey, {
          items,
          albums,
          expiresAt: Date.now() + YT_SEARCH_CACHE_TTL_MS,
        });
      };

      if (!apiKey) {
        if (isFallbackEnabled) {
          try {
            const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
            const searchRes = await fetcher(ytSearchUrl, {
              signal: AbortSignal.timeout(6000),
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'vi,en;q=0.9'
              }
            });

            if (searchRes.ok) {
              const html = await searchRes.text();
              let validItems: Track[] = [];
              const rawSearchSignals = new Map<string, RawSearchSignal>();
              const albums: OnlineAlbumResult[] = [];
              const seenAlbumIds = new Set<string>();

              // Method A: Parse ytInitialData for structured metadata with real duration + albums/playlists
              let data: any = null;
              const ytMatch = /ytInitialData\s*=\s*(\{[\s\S]+?\});\s*(?:var\s|<\/script>)/.exec(html) ||
                /var\s+ytInitialData\s*=\s*(\{[\s\S]+?\});/.exec(html);
              if (ytMatch) {
                try {
                  data = JSON.parse(ytMatch[1]);
                } catch {}
              }
              if (!data) {
                const startIdx = html.indexOf('var ytInitialData = ');
                if (startIdx !== -1) {
                  const endIdx = html.indexOf(';</script>', startIdx);
                  if (endIdx !== -1) {
                    try {
                      data = JSON.parse(html.slice(startIdx + 'var ytInitialData = '.length, endIdx));
                    } catch {}
                  }
                }
              }

              if (data) {
                try {
                  const videoRenderers: any[] = [];
                  const playlistRenderers: any[] = [];
                  const lockupViewModels: any[] = [];
                  const walk = (o: any) => {
                    if (!o || typeof o !== 'object') return;
                    if (o.videoRenderer) videoRenderers.push(o.videoRenderer);
                    if (o.playlistRenderer) playlistRenderers.push(o.playlistRenderer);
                    if (o.lockupViewModel) lockupViewModels.push(o.lockupViewModel);
                    for (const k of Object.keys(o)) walk(o[k]);
                  };
                  walk(data);

                  let scannedVideos = 0;
                  for (const v of videoRenderers) {
                    if (scannedVideos >= 24 && validItems.length >= 24) break;
                    const rawId = v.videoId;
                    if (!rawId || typeof rawId !== 'string' || !youtubeVideoIdPattern.test(rawId)) continue;
                    scannedVideos++;
                    const rawTitle = extractYtText(v.title);
                    const author = extractYtText(v.ownerText) || 'YouTube';
                    const lengthText = extractYtText(v.lengthText);
                    const durationSec = parseDurationSec(lengthText);

                    // STRICT MUSIC FILTER: drop audiobooks, stories, podcasts, news, full albums, short teasers
                    if (!isMusicTrackCandidate({ title: rawTitle, channel: author, durationSec })) {
                      continue;
                    }

                    const videoId = rawId;
                    const descSnippet = extractYtText(v.detailedMetadataSnippets?.[0]?.snippetText)
                      || extractYtText(v.descriptionSnippet);
                    rawSearchSignals.set(videoId, {
                      rawTitle,
                      channel: author,
                      description: descSnippet,
                      durationSec,
                    });
                    const cleanChannel = author.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
                    const title = cleanTrackTitle(rawTitle, cleanChannel || author);
                    const artist = cleanChannel || 'YouTube';
                    const artworkUrl = extractYtThumbnail(v.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

                    validItems.push({
                      id: `yt-${videoId}`,
                      provider: 'youtube' as const,
                      youtube_id: videoId,
                      title,
                      artist,
                      album: 'YouTube Music',
                      duration_ms: durationSec * 1000,
                      source_url: `https://www.youtube.com/watch?v=${videoId}`,
                      artwork_url: artworkUrl,
                      streamable: false,
                      ...(typeof v.status?.embeddable === 'boolean' ? { embeddable: v.status.embeddable } : {}),
                      license_type: 'Standard YouTube License',
                      attribution_text: author,
                      analytics_allowed: false
                    });

                    if (validItems.length >= 24) break;
                  }

                  const pushAlbumCandidate = (
                    rawPlaylistId: unknown,
                    rawTitle: string,
                    rawArtist: string,
                    artworkUrl: string | null,
                    trackCount?: number
                  ) => {
                    if (albums.length >= 12) return;
                    if (typeof rawPlaylistId !== 'string') return;
                    const playlistId = rawPlaylistId.trim();
                    if (!/^[A-Za-z0-9_-]{10,}$/.test(playlistId) || /^RD/.test(playlistId)) return;
                    if (seenAlbumIds.has(playlistId)) return;
                    const cleanTitle = rawTitle.trim();
                    if (!cleanTitle) return;
                    const cleanArtist = rawArtist.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music';
                    if (!isMusicTrackCandidate({ title: cleanTitle, channel: cleanArtist })) return;
                    seenAlbumIds.add(playlistId);
                    albums.push({
                      id: playlistId,
                      title: cleanTitle,
                      artist: cleanArtist,
                      artwork_url: artworkUrl,
                      ...(trackCount && trackCount > 0 ? { track_count: trackCount } : {}),
                      source_url: `https://www.youtube.com/playlist?list=${playlistId}`,
                    });
                  };

                  for (const pl of playlistRenderers) {
                    const plTitle = extractYtText(pl.title);
                    const plArtist = extractYtText(pl.shortBylineText) || extractYtText(pl.longBylineText) || '';
                    const countRaw = extractYtText(pl.videoCount) || extractYtText(pl.videoCountText);
                    const countNum = parseInt(countRaw.replace(/\D/g, ''), 10);
                    const artworkUrl =
                      extractYtThumbnail(pl.thumbnails?.[0]) ||
                      extractYtThumbnail(pl.thumbnail) ||
                      extractYtThumbnail(pl.thumbnailRenderer?.playlistVideoThumbnailRenderer?.thumbnail);
                    pushAlbumCandidate(
                      pl.playlistId,
                      plTitle,
                      plArtist,
                      artworkUrl,
                      Number.isFinite(countNum) && countNum > 0 ? countNum : undefined
                    );
                  }

                  for (const lvm of lockupViewModels) {
                    const contentType = String(lvm.contentType || '');
                    const cmd = lvm.rendererContext?.commandContext?.onTap?.innertubeCommand;
                    const watchListId = cmd?.watchEndpoint?.playlistId;
                    const browseIdRaw = typeof cmd?.browseEndpoint?.browseId === 'string'
                      ? cmd.browseEndpoint.browseId.replace(/^VL/, '')
                      : undefined;
                    const rawId = watchListId || lvm.contentId || browseIdRaw;
                    const isPlaylistLockup =
                      contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
                      contentType === 'LOCKUP_CONTENT_TYPE_ALBUM' ||
                      (typeof rawId === 'string' && /^(?:OLAK5uy_|PL)[A-Za-z0-9_-]{8,}$/.test(rawId));
                    if (!isPlaylistLockup) continue;

                    const metaVm = lvm.metadata?.lockupMetadataViewModel;
                    const title = extractYtText(metaVm?.title);
                    const rows = Array.isArray(metaVm?.metadata?.contentMetadataViewModel?.metadataRows)
                      ? metaVm.metadata.contentMetadataViewModel.metadataRows
                      : [];
                    let artist = '';
                    let trackCount: number | undefined;
                    for (const row of rows) {
                      const parts = Array.isArray(row?.metadataParts) ? row.metadataParts : [];
                      for (const part of parts) {
                        const partText = extractYtText(part?.text).trim();
                        if (!partText) continue;
                        const countMatch = /(\d+)\s*(?:video|videos|track|tracks|bài)/i.exec(partText);
                        if (countMatch) {
                          const parsed = parseInt(countMatch[1], 10);
                          if (Number.isFinite(parsed) && parsed > 0) trackCount = parsed;
                          continue;
                        }
                        if (/^(?:album|playlist|ep|single|view full playlist|xem toàn bộ danh sách phát)$/i.test(partText)) {
                          continue;
                        }
                        if (!artist) artist = partText;
                      }
                    }

                    const imgVm = lvm.contentImage;
                    const artworkUrl =
                      extractYtThumbnail(imgVm?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image) ||
                      extractYtThumbnail(imgVm?.thumbnailViewModel?.image) ||
                      extractYtThumbnail(lvm.thumbnail);

                    pushAlbumCandidate(rawId, title, artist, artworkUrl, trackCount);
                  }
                } catch {
                  // Fall back to oembed approach below
                }
              }

              // Method B: Fallback regex + oembed verification if ytInitialData parsing produced no items
              if (validItems.length === 0) {
                const videoIds = [...new Set([...html.matchAll(/\/watch\?v=([a-zA-Z0-9_-]{11})/g)].map((m) => m[1]))].slice(0, 8);
                if (videoIds.length > 0) {
                  const verifiedItems = await Promise.all(
                    videoIds.map(async (vid) => {
                      try {
                        const oembedRes = await fetcher(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${vid}&format=json`, {
                          signal: AbortSignal.timeout(4000)
                        });
                        if (!oembedRes.ok) return null;
                        const oembed = await oembedRes.json() as { title?: string; author_name?: string };
                        if (!oembed.title) return null;

                        const rawTitle = oembed.title;
                        const author = oembed.author_name || 'YouTube';

                        if (!isMusicTrackCandidate({ title: rawTitle, channel: author })) {
                          return null;
                        }

                        const videoId = vid;
                        rawSearchSignals.set(videoId, {
                          rawTitle,
                          channel: author,
                          description: '',
                          durationSec: 0,
                        });
                        const cleanChannel = author.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
                        const title = cleanTrackTitle(rawTitle, cleanChannel || author);
                        const artist = cleanChannel || 'YouTube';

                        return {
                          id: `yt-${videoId}`,
                          provider: 'youtube' as const,
                          youtube_id: videoId,
                          title,
                          artist,
                          album: 'YouTube Music',
                          duration_ms: 0,
                          source_url: `https://www.youtube.com/watch?v=${videoId}`,
                          artwork_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                          streamable: false,
                          ...(typeof (oembed as any).status?.embeddable === 'boolean' ? { embeddable: (oembed as any).status.embeddable } : {}),
                          license_type: 'Standard YouTube License',
                          attribution_text: oembed.author_name,
                          analytics_allowed: false
                        };
                      } catch {
                        return null;
                      }
                    })
                  );
                  validItems = verifiedItems.filter((t): t is NonNullable<typeof t> => t !== null);
                }
              }

              if (validItems.length > 0 || albums.length > 0) {
                validItems = rankYouTubeSearchTracks(validItems, rawSearchSignals);
                saveYtSearchCache(validItems, albums);
                return reply.send({
                  ok: true,
                  items: validItems,
                  albums,
                  providerStatus: 'ready'
                });
              }
            }
          } catch {
            // Fall through to missing_config response
          }
        }

        return reply.send({
          ok: true,
          items: [],
          albums: [],
          providerStatus: 'missing_config',
          message: 'Chưa cấu hình YOUTUBE_DATA_API_KEY trên máy chủ.'
        });
      }

      try {
        const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('videoCategoryId', '10'); // Music category
        searchUrl.searchParams.set('q', query);
        searchUrl.searchParams.set('maxResults', '24');
        searchUrl.searchParams.set('regionCode', regionCode);
        searchUrl.searchParams.set('key', apiKey);

        const playlistUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        playlistUrl.searchParams.set('part', 'snippet');
        playlistUrl.searchParams.set('type', 'playlist');
        playlistUrl.searchParams.set('q', query);
        playlistUrl.searchParams.set('maxResults', '8');
        playlistUrl.searchParams.set('regionCode', regionCode);
        playlistUrl.searchParams.set('key', apiKey);

        const [res, playlistRes] = await Promise.all([
          fetcher(searchUrl.href, {signal: AbortSignal.timeout(6000), redirect: 'error'}),
          fetcher(playlistUrl.href, {signal: AbortSignal.timeout(6000), redirect: 'error'}).catch(() => null)
        ]);
        if (!res.ok) {
          let errData: any = null;
          try {
            errData = await res.json();
          } catch {}
          const reason = errData?.error?.errors?.[0]?.reason || '';
          const message = errData?.error?.message || '';
          const isKeyInvalid = res.status === 400 || reason === 'keyInvalid' || reason === 'badRequest' || /api key/i.test(message);
          const isQuota = res.status === 403 && (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || /quota/i.test(message));

          if (isKeyInvalid) {
            return reply.send({
              ok: true,
              items: [],
              albums: [],
              providerStatus: 'invalid_key',
              message: 'Khóa YOUTUBE_DATA_API_KEY không hợp lệ hoặc đã hết hạn.'
            });
          }
          if (isQuota || res.status === 403) {
            return reply.send({
              ok: true,
              items: [],
              albums: [],
              providerStatus: 'quota_exceeded',
              message: 'Hết hạn mức YouTube Data API trong ngày.'
            });
          }
          return reply.code(502).send({ok: false, error: 'YouTube API trả về lỗi.'});
        }

        const data = await res.json() as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: {
              title?: string;
              channelTitle?: string;
              description?: string;
              thumbnails?: { high?: { url?: string }; default?: { url?: string } };
            };
            status?: {
              embeddable?: boolean;
            };
          }>;
        };

        const rawItems = Array.isArray(data.items) ? data.items : [];
        const apiSearchSignals = new Map<string, RawSearchSignal>();
        const items = rankYouTubeSearchTracks(
          rawItems
            .map((item) => {
              const rawId = item.id?.videoId;
              if (!rawId || !youtubeVideoIdPattern.test(rawId)) return null;
              const videoId = rawId;
              const rawTitle = item.snippet?.title ?? 'Video YouTube';
              const rawChannel = item.snippet?.channelTitle ?? 'YouTube';
              const artist = rawChannel.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube';

              if (!isMusicTrackCandidate({ title: rawTitle, channel: rawChannel })) {
                return null;
              }

              apiSearchSignals.set(videoId, {
                rawTitle,
                channel: rawChannel,
                description: item.snippet?.description ?? '',
                durationSec: 0,
              });

              const title = cleanTrackTitle(rawTitle, artist);
              const artworkUrl = item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.default?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
              const embeddable = typeof item.status?.embeddable === 'boolean' ? item.status.embeddable : undefined;
              return {
                id: `yt-${videoId}`,
                provider: 'youtube' as const,
                youtube_id: videoId,
                title,
                artist,
                album: 'YouTube',
                duration_ms: 0,
                source_url: `https://www.youtube.com/watch?v=${videoId}`,
                artwork_url: artworkUrl,
                streamable: false,
                ...(embeddable !== undefined ? { embeddable } : {}),
                license_type: 'Standard YouTube License',
                attribution_text: item.snippet?.channelTitle,
                analytics_allowed: false
              };
            })
            .filter((t): t is NonNullable<typeof t> => t !== null),
          apiSearchSignals,
        );

        const albums: OnlineAlbumResult[] = [];
        if (playlistRes && playlistRes.ok) {
          try {
            const plData = await playlistRes.json() as {
              items?: Array<{
                id?: { playlistId?: string };
                snippet?: {
                  title?: string;
                  channelTitle?: string;
                  thumbnails?: { high?: { url?: string }; default?: { url?: string } };
                };
              }>;
            };
            const seenPl = new Set<string>();
            for (const pl of Array.isArray(plData.items) ? plData.items : []) {
              const plId = pl.id?.playlistId;
              if (!plId || !/^[A-Za-z0-9_-]{10,}$/.test(plId) || /^RD/.test(plId) || seenPl.has(plId)) continue;
              const rawTitle = (pl.snippet?.title ?? '').trim();
              const plArtist = pl.snippet?.channelTitle?.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music';
              if (!rawTitle || !isMusicTrackCandidate({ title: rawTitle, channel: plArtist })) continue;
              seenPl.add(plId);
              albums.push({
                id: plId,
                title: rawTitle,
                artist: plArtist,
                artwork_url: pl.snippet?.thumbnails?.high?.url || pl.snippet?.thumbnails?.default?.url || null,
                source_url: `https://www.youtube.com/playlist?list=${plId}`,
              });
            }
          } catch {
            // Best-effort playlist search
          }
        }

        saveYtSearchCache(items, albums);
        return reply.send({
          ok: true,
          items,
          albums,
          providerStatus: 'ready'
        });
      } catch {
        return reply.code(502).send({ok: false, error: 'Không thể kết nối đến máy chủ YouTube.'});
      }
    });

    limited.get('/api/recommendations/artist-radar', {onRequest: requireMediaAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const {artists: rawArtists, variant: rawVariant} = request.query as {artists?: unknown; variant?: unknown};
      if (typeof rawArtists !== 'string' || !rawArtists.trim()) {
        return reply.code(200).send({ok: true, items: []});
      }

      const parsedVariant = typeof rawVariant === 'string' || typeof rawVariant === 'number'
        ? Number.parseInt(String(rawVariant), 10)
        : 0;
      const variant = Number.isFinite(parsedVariant) && parsedVariant >= 0 ? parsedVariant % 10 : 0;
      const variantBucket = variant % 3;

      const artistList: string[] = [];
      const seenNormArtists = new Set<string>();
      for (const part of rawArtists.split(',')) {
        const cleaned = part.trim().slice(0, 80);
        const norm = normalizeRadarText(cleaned);
        if (!cleaned || !norm || seenNormArtists.has(norm)) continue;
        seenNormArtists.add(norm);
        artistList.push(cleaned);
        if (artistList.length >= 4) break;
      }

      if (artistList.length === 0) {
        return reply.code(200).send({ok: true, items: []});
      }

      const fetchForArtist = async (artist: string): Promise<Track[]> => {
        const normArtist = normalizeRadarText(artist);
        const cacheKey = `${normArtist}::${variantBucket}`;
        const now = Date.now();
        const cached = artistRadarCache.get(cacheKey);
        if (cached) {
          if (cached.expiresAt > now) {
            artistRadarCache.delete(cacheKey);
            artistRadarCache.set(cacheKey, cached);
            return cached.items;
          }
          artistRadarCache.delete(cacheKey);
        }

        try {
          const query = buildArtistRadarQuery(artist, variantBucket);
          const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
          const res = await fetcher(ytSearchUrl, {
            signal: AbortSignal.timeout(4500),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept-Language': 'vi,en;q=0.9',
            },
          });
          if (!res.ok) return [];

          const html = await res.text();
          const data = parseYtInitialDataFromHtml(html);
          if (!data) return [];

          const videoRenderers: any[] = [];
          const walk = (node: any) => {
            if (!node || typeof node !== 'object') return;
            if (node.videoRenderer) videoRenderers.push(node.videoRenderer);
            for (const k of Object.keys(node)) walk(node[k]);
          };
          walk(data);

          const rawSignals = new Map<string, RawSearchSignal>();
          const candidates: Track[] = [];
          const seenVideoIds = new Set<string>();

          let scanned = 0;
          for (const v of videoRenderers) {
            if (scanned >= 32 || candidates.length >= 16) break;
            const rawId = v?.videoId;
            if (!rawId || typeof rawId !== 'string' || !youtubeVideoIdPattern.test(rawId) || seenVideoIds.has(rawId)) {
              continue;
            }
            scanned++;
            const rawTitle = extractYtText(v.title);
            const author = extractYtText(v.ownerText) || 'YouTube';
            const durationSec = parseDurationSec(extractYtText(v.lengthText));

            if (durationSec < ARTIST_RADAR_MIN_SEC || durationSec > ARTIST_RADAR_MAX_SEC) continue;
            if (isRadarJunkCandidate(rawTitle, author)) continue;
            if (!matchesRadarTargetArtist(rawTitle, author, artist)) continue;
            if (!isMusicTrackCandidate({title: rawTitle, channel: author, durationSec})) continue;

            seenVideoIds.add(rawId);
            const descSnippet =
              extractYtText(v.detailedMetadataSnippets?.[0]?.snippetText) ||
              extractYtText(v.descriptionSnippet);
            rawSignals.set(rawId, {
              rawTitle,
              channel: author,
              description: descSnippet,
              durationSec,
            });

            const cleanChannel = author.replace(/\s+official$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
            const title = cleanRadarTrackTitle(rawTitle, cleanChannel || artist, artist);
            const displayArtist = cleanChannel || artist;
            const artworkUrl = extractYtThumbnail(v.thumbnail) || `https://i.ytimg.com/vi/${rawId}/hqdefault.jpg`;

            candidates.push({
              id: `yt-${rawId}`,
              provider: 'youtube',
              youtube_id: rawId,
              title,
              artist: displayArtist,
              album: 'Mới phát hành',
              duration_ms: durationSec * 1000,
              source_url: `https://www.youtube.com/watch?v=${rawId}`,
              artwork_url: artworkUrl,
              streamable: false,
              ...(typeof v.status?.embeddable === 'boolean' ? {embeddable: v.status.embeddable} : {}),
              license_type: 'Standard YouTube License',
              attribution_text: author,
              analytics_allowed: false,
            });
          }

          const ranked = rankYouTubeSearchTracks(candidates, rawSignals);
          const deduped: Track[] = [];
          const seenTitles = new Set<string>();
          for (const item of ranked) {
            const titleKey = normalizeRadarText(item.title);
            if (!titleKey || seenTitles.has(titleKey)) continue;
            seenTitles.add(titleKey);
            deduped.push({...item, analytics_allowed: false});
            if (deduped.length >= 12) break;
          }

          if (artistRadarCache.size >= ARTIST_RADAR_CACHE_MAX) {
            const oldestKey = artistRadarCache.keys().next().value;
            if (oldestKey !== undefined) artistRadarCache.delete(oldestKey);
          }
          artistRadarCache.set(cacheKey, {
            items: deduped,
            expiresAt: Date.now() + ARTIST_RADAR_CACHE_TTL_MS,
          });
          return deduped;
        } catch {
          return [];
        }
      };

      try {
        const perArtistLists = await Promise.all(artistList.map((artist) => fetchForArtist(artist)));
        const rotationStep = Math.floor(variant / 3) * 2;
        const rotatedLists = perArtistLists.map((list) => {
          if (rotationStep <= 0 || list.length <= 2) return list;
          const offset = rotationStep % list.length;
          return [...list.slice(offset), ...list.slice(0, offset)];
        });

        // Round-robin interleave across artists into 10-12 unique tracks
        const merged: Track[] = [];
        const seenIds = new Set<string>();
        const seenTitleKeys = new Set<string>();
        const maxLen = Math.max(0, ...rotatedLists.map((l) => l.length));

        for (let idx = 0; idx < maxLen && merged.length < 12; idx++) {
          for (const list of rotatedLists) {
            if (merged.length >= 12) break;
            const track = list[idx];
            if (!track) continue;
            const ytKey = track.youtube_id || track.id;
            const titleKey = normalizeRadarText(track.title);
            if (seenIds.has(ytKey) || (titleKey && seenTitleKeys.has(titleKey))) continue;
            seenIds.add(ytKey);
            if (titleKey) seenTitleKeys.add(titleKey);
            merged.push({...track, analytics_allowed: false});
          }
        }

        return reply.code(200).send({ok: true, items: merged});
      } catch {
        return reply.code(200).send({ok: true, items: []});
      }
    });

    limited.get('/api/tracks/discover', {config:{rateLimit:{max:20,timeWindow:'1 minute'}}}, async (request, reply) => {
      const {feed = 'trending', genre} = request.query as {feed?: string; genre?: string};
      if (!['trending', 'latest'].includes(feed) || (genre && (feed !== 'trending' || !discoveryGenres.has(genre)))) {
        return reply.code(400).send({error: 'Invalid discovery feed or genre'});
      }

      const url = new URL('https://api.audius.co/v1/tracks/' + feed);
      url.searchParams.set('limit', '36');
      url.searchParams.set('app_name', process.env.AUDIUS_APP_NAME ?? 'SWMusicLocal');
      if (process.env.AUDIUS_API_KEY) url.searchParams.set('api_key', process.env.AUDIUS_API_KEY);
      if (feed === 'trending') url.searchParams.set('time', 'week');
      if (genre) url.searchParams.set('genre', genre);

      reply.header('Cache-Control', 'no-store');
      if (!store.query) return reply.code(503).send({error: 'Reviewed catalog unavailable'});
      try {
        if (!(await getReviewedProviders(store.query)).has('audius')) return {tracks: []};
      } catch {
        return reply.code(503).send({error: 'Reviewed catalog unavailable'});
      }

      let tracks: Track[];
      try {
        const upstream = await fetcher(url, {signal: AbortSignal.timeout(9000), redirect: 'error'});
        if (!upstream.ok) return reply.code(502).send({error: 'Music provider unavailable'});
        const body = await upstream.json() as {data?: Array<{
          id?: string; title?: string; duration?: number; permalink?: string;
          is_streamable?: boolean; is_stream_gated?: boolean;
          user?: {name?: string}; artwork?: Record<string, string>;
        }>};
        if (!Array.isArray(body.data)) return reply.code(502).send({error: 'Invalid music provider response'});
        const candidates = new Map<string, Track>();
        for (const row of body.data) {
          if (!row?.id || !row.title || !row.permalink?.startsWith('/') || row.permalink.startsWith('//') ||
              row.is_streamable !== true || row.is_stream_gated || !(Number(row.duration) > 0) ||
              !Number.isFinite(Number(row.duration))) continue;
          const source = new URL(row.permalink, 'https://audius.co');
          if (source.origin !== 'https://audius.co') continue;
          const artwork = row.artwork?.['480x480'] ?? row.artwork?.['150x150'];
          candidates.set(row.id, {
            id: row.id,
            title: row.title,
            artist: row.user?.name ?? 'Nghệ sĩ Audius',
            duration_ms: Math.round(Number(row.duration) * 1000),
            artwork_url: artwork?.startsWith('https://') ? artwork : null,
            source_url: source.href,
            streamable: true
          });
        }
        tracks = [...candidates.values()];
      } catch {
        return reply.code(502).send({error: 'Music provider unavailable'});
      }
      try {
        return {tracks: await reviewOnlineTracks(store.query, tracks)};
      } catch {
        return reply.code(503).send({error: 'Reviewed catalog unavailable'});
      }
    });
    limited.get('/api/tracks/search', {config:{rateLimit:{max:20,timeWindow:'1 minute'}}}, async(req,reply)=>{
      reply.header('Cache-Control', 'no-store');
      const query=(req.query as Record<string,unknown>).q;
      if(typeof query!=='string'||!query.trim()||query.length>120) return reply.code(400).send({error:'Query must be 1–120 characters'});
      const url=new URL('https://api.audius.co/v1/tracks/search');
      url.search=new URLSearchParams({query:query.trim(),limit:'50',app_name:process.env.AUDIUS_APP_NAME??'SWMusicLocal'}).toString();
      if(process.env.AUDIUS_API_KEY)url.searchParams.set('api_key',process.env.AUDIUS_API_KEY);
      const queryReviewed = store.query;
      const reviewed = queryReviewed ? getReviewedProviders(queryReviewed) : Promise.resolve(null);
      const audiusRequest = async () => {
        const providers = await reviewed;
        if (!providers || !queryReviewed) throw new Error('Reviewed catalog unavailable');
        if (!providers.has('audius')) return [];
        const result=await fetcher(url,{signal:AbortSignal.timeout(6000),redirect:'error'});
        if (!result.ok) throw new Error('Audius unavailable');
        const body=await result.json() as {data?:Array<Record<string,any>>};
        if (!Array.isArray(body.data)) throw new Error('Invalid Audius response');
        const tracks:Track[]=body.data.filter(t=>t?.id && t.title && t.is_streamable===true&&!t.is_stream_gated).map(t=>({
          id:String(t.id),title:String(t.title),artist:String(t.user?.name??'Unknown artist'),duration_ms:Number(t.duration)*1000,
          source_url:new URL(String(t.permalink??''),'https://audius.co').href,
          artwork_url:t.artwork?.['480x480']??null,streamable:true,
        })).filter(t=>t.source_url.startsWith('https://audius.co/')&&Number.isFinite(t.duration_ms)&&t.duration_ms>0);
        return reviewOnlineTracks(queryReviewed, tracks);
      };
      const jamendoId = process.env.JAMENDO_CLIENT_ID?.trim();
      const jamendoRequest = async () => {
        if (!jamendoId) return null;
        const providers = await reviewed;
        if (!providers || !queryReviewed) throw new Error('Reviewed catalog unavailable');
        if (!providers.has('jamendo')) return [];
        return reviewOnlineTracks(queryReviewed, await searchJamendo(fetcher, query.trim(), jamendoId));
      };
      const bundledRequest = async () => queryReviewed && (await reviewed)?.has('incompetech')
        ? searchBundledCatalog(queryReviewed, query.trim()) : [];
      const [audius, itunes, jamendo, bundled] = await Promise.allSettled([
        audiusRequest(), searchItunes(fetcher, query.trim()), jamendoRequest(), bundledRequest()
      ]);
      if (audius.status === 'rejected' && itunes.status === 'rejected' &&
          (jamendo.status === 'rejected' || jamendo.value === null) &&
          (bundled.status === 'rejected' || !bundled.value.length)) return reply.code(502).send({error:'Music providers unavailable'});
      const result: SearchResults = {tracks: [], catalog: [], unavailable: []};
      if (bundled.status === 'fulfilled') result.tracks.push(...bundled.value);
      else result.unavailable.push('Incompetech');
      if (audius.status === 'fulfilled') result.tracks.push(...audius.value);
      else result.unavailable.push('Audius');
      if (jamendo.status === 'fulfilled' && jamendo.value) result.tracks.push(...jamendo.value);
      if (jamendo.status === 'rejected') result.unavailable.push('Jamendo');
      if (itunes.status === 'fulfilled') result.catalog = itunes.value;
      else result.unavailable.push('iTunes');
      return result;
    });
    limited.post('/api/events', {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute'
        }
      }
    }, async (req, reply) => {
      const isProduction = process.env.NODE_ENV === 'production';
      if (!isProduction && !telemetryDevEnabled()) return reply.code(503).send({error: 'collector_disabled'});
      if (!isProduction && !isLocalTelemetryRequest(req)) return reply.code(403).send({error: 'collector_requires_loopback'});
      try {
        const expected = expectedTelemetryAccount(req);
        const user = store.query ? await readAccountSession(req, store.query) : null;
        if (expected !== (user?.id ?? undefined)) return reply.code(409).send({error: 'account_scope_changed'});
        if (isProduction && !user) return reply.code(401).send({error: 'unauthenticated_telemetry'});
        if ((user || req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) &&
            !isAccountMutationAllowed(req, allowedOrigin)) {
          return reply.code(403).send({error: 'invalid_origin'});
        }

        const parsed = batchSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid event batch',
            issues: parsed.error.issues.map((issue) => ({path: issue.path, message: issue.message}))
          });
        }
        const {events} = parsed.data;
        if (events.some((event) => event.sequence_no > 2_147_483_647)) {
          return reply.code(400).send({error: 'Invalid event sequence'});
        }
        if (!isProduction && events.some((event) => event.environment !== 'dev')) {
          return reply.code(400).send({error: 'Local collector accepts dev events only'});
        }
        if (isProduction && events.some((event) => event.is_synthetic)) {
          return reply.code(400).send({error: 'Synthetic events are not accepted in production'});
        }

        if (user) {
          const key = readTelemetryKey();
          if (!key || !store.query) return reply.code(503).send({error: 'telemetry_unavailable'});
          const {subjectKey, events: preparedEvents} = prepareAccountTelemetry(user.id, events, key);
          const result = await store.query(
            'SELECT accepted, duplicates, reason FROM app.record_account_telemetry($1, $2, $3, $4, $5::jsonb, $6)',
            [user.id, telemetryPolicyVersion, key.version, subjectKey, JSON.stringify(preparedEvents), isProduction]
          );
          const row = result.rows[0];
          if (!row || row.reason === 'key_version_conflict') return reply.code(503).send({error: 'telemetry_unavailable'});
          return {accepted: row.accepted, duplicates: row.duplicates, ...(row.reason && {reason: row.reason})};
        }

        const stampedEvents: StampedEvent[] = events.map((event) => ({
          ...event,
          user_id: null,
          data_origin: event.is_synthetic
            ? 'synthetic'
            : (event.user_group === 'internal_dogfood' ? 'internal_dogfood' : 'unknown')
        }));
        const inserted = await store.insert(stampedEvents);
        return {accepted: inserted, duplicates: events.length - inserted};
      } catch {
        return reply.code(503).send({ error: 'Event store unavailable; retry with identical event IDs' });
      }
    });

    limited.get('/api/licenses/policy', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_req, reply) => {
      if (!store.query) {
        return reply.code(501).send({ error: 'License policy queries not supported' });
      }
      const now = Date.now();
      if (licensePolicyCache && licensePolicyCache.expiresAt > now) {
        return { policies: licensePolicyCache.policies };
      }
      try {
        const policies = await getLicensePolicies(store.query);
        licensePolicyCache = { policies, expiresAt: now + LICENSE_POLICY_CACHE_TTL_MS };
        return { policies };
      } catch {
        return reply.code(500).send({ error: 'Failed to retrieve license policies' });
      }
    });

    limited.get('/api/analytics/playback-kpi', {onRequest: requireAnalyticsAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
    if (!store.query) {
      return reply.code(501).send({ error: 'Analytics queries not supported by current event store' });
    }
    const query = request.query as {include_dogfood?: string; data_origin?: unknown};
    const dataOrigin = query.data_origin === undefined
      ? (query.include_dogfood === 'true' ? 'internal_dogfood' : 'real_beta')
      : query.data_origin;
    if (typeof dataOrigin !== 'string' || !playbackDataOrigins.has(dataOrigin)) {
      return reply.code(400).send({error: 'Invalid playback data_origin'});
    }

    const summarySql = `
      SELECT
        COUNT(*)::int AS total_observed_plays,
        COUNT(*)::int AS total_requested,
        COUNT(*) FILTER (WHERE is_started)::int AS n_started,
        COUNT(*) FILTER (WHERE outcome_status = 'start_error')::int AS n_start_error,
        COUNT(*) FILTER (WHERE outcome_status = 'cancelled_before_start')::int AS n_cancelled_before_start,
        COUNT(*) FILTER (WHERE outcome_status = 'pending')::int AS n_pending,
        COUNT(*) FILTER (WHERE outcome_status = 'censored' AND NOT is_started)::int AS n_censored_before_start,
        COUNT(*) FILTER (WHERE outcome_status = 'censored' AND is_started)::int AS n_censored_after_start,
        COUNT(*) FILTER (WHERE outcome_status = 'censored')::int AS n_censored,
        COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized)::int AS n_eligible_attempts,
        COUNT(*) FILTER (WHERE outcome_status = 'start_error' AND is_eligible_attempt AND is_finalized)::int AS n_start_errors,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE outcome_status = 'start_error' AND is_eligible_attempt AND is_finalized)
          / NULLIF(COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized), 0),
          2
        )::float AS start_error_rate_pct,

        COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL)::int AS n_ttfa_valid,
        COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL)::int AS n_valid_ttfa,
        ROUND((PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY ttfa_ms)
          FILTER (WHERE is_started AND ttfa_ms IS NOT NULL))::numeric, 0)::float AS ttfa_p50_ms,
        ROUND((PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY ttfa_ms)
          FILTER (WHERE is_started AND ttfa_ms IS NOT NULL))::numeric, 0)::float AS ttfa_p95_ms,

        COUNT(*) FILTER (WHERE is_started AND is_finalized)::int AS n_started_finalized,
        COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_completed)::int AS n_completed,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_completed)
          / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
          2
        )::float AS completion_rate_pct,

        COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_hard_skip)::int AS n_hard_skips,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_hard_skip)
          / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
          2
        )::float AS early_skip_rate_pct,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND outcome_status = 'censored')
          / NULLIF(COUNT(*) FILTER (WHERE is_started), 0),
          2
        )::float AS censored_after_start_rate_pct,
        COUNT(*) FILTER (WHERE outcome_status = 'playback_error')::int AS n_playback_errors_after_start
      FROM dw.fact_playback
      WHERE data_origin = $1;
    `;

    const byContextSql = `
      SELECT
        provider,
        context_type,
        COUNT(*)::int AS total_observed_plays,
        COUNT(*)::int AS total_requested,
        COUNT(*) FILTER (WHERE is_started)::int AS n_started,
        COUNT(*) FILTER (WHERE outcome_status = 'start_error')::int AS n_start_error,
        COUNT(*) FILTER (WHERE outcome_status = 'cancelled_before_start')::int AS n_cancelled_before_start,
        COUNT(*) FILTER (WHERE outcome_status = 'pending')::int AS n_pending,
        COUNT(*) FILTER (WHERE outcome_status = 'censored' AND NOT is_started)::int AS n_censored_before_start,
        COUNT(*) FILTER (WHERE outcome_status = 'censored' AND is_started)::int AS n_censored_after_start,
        COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized)::int AS n_eligible_attempts,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE outcome_status = 'start_error' AND is_eligible_attempt AND is_finalized)
          / NULLIF(COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized), 0),
          2
        )::float AS start_error_rate_pct,
        COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL)::int AS n_ttfa_valid,
        COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL)::int AS n_valid_ttfa,
        ROUND((PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY ttfa_ms)
          FILTER (WHERE is_started AND ttfa_ms IS NOT NULL))::numeric, 0)::float AS ttfa_p50_ms,
        ROUND((PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY ttfa_ms)
          FILTER (WHERE is_started AND ttfa_ms IS NOT NULL))::numeric, 0)::float AS ttfa_p95_ms,
        COUNT(*) FILTER (WHERE is_started AND is_finalized)::int AS n_started_finalized,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_completed)
          / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
          2
        )::float AS completion_rate_pct,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_hard_skip)
          / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
          2
        )::float AS early_skip_rate_pct,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE is_started AND outcome_status = 'censored')
          / NULLIF(COUNT(*) FILTER (WHERE is_started), 0),
          2
        )::float AS censored_after_start_rate_pct
      FROM dw.fact_playback
      WHERE data_origin = $1
      GROUP BY provider, context_type
      ORDER BY total_observed_plays DESC;
    `;

    const dqSql = `
      WITH raw_stats AS (
        SELECT
          COUNT(*)::int AS raw_play_count,
          COUNT(*) FILTER (WHERE NOT EXISTS (
            SELECT 1 FROM dw.fact_playback f
            WHERE f.play_id = r.play_id AND f.data_origin = $1
          ))::int AS reconciliation_gap
        FROM analytics.play_candidates r
        WHERE r.data_origin = $1
      ),
      fact_stats AS (
        SELECT
          COUNT(*)::int AS fact_play_count,
          COUNT(*) FILTER (
            WHERE track_duration_ms > 0 AND listened_ms > track_duration_ms * 1.2
          )::int AS duration_outlier_count
        FROM dw.fact_playback
        WHERE data_origin = $1
      ),
      dup_stats AS (
        SELECT COUNT(*)::int AS duplicate_play_id_count
        FROM (
          SELECT play_id FROM dw.fact_playback WHERE data_origin = $1 GROUP BY play_id HAVING COUNT(*) > 1
        ) d
      ),
      wm AS (
        SELECT last_received_at, updated_at
        FROM dw.etl_watermarks
        WHERE job_name = 'reduce_fact_playback'
        LIMIT 1
      )
      SELECT
        r.raw_play_count,
        f.fact_play_count,
        r.reconciliation_gap,
        d.duplicate_play_id_count,
        f.duration_outlier_count,
        w.last_received_at AS watermark_last_received_at,
        w.updated_at AS watermark_updated_at
      FROM raw_stats r
      CROSS JOIN fact_stats f
      CROSS JOIN dup_stats d
      LEFT JOIN wm w ON TRUE;
    `;

    try {
      const [summaryRes, byContextRes, dqRes] = await Promise.all([
        store.query(summarySql, [dataOrigin]),
        store.query(byContextSql, [dataOrigin]),
        store.query(dqSql, [dataOrigin])
      ]);

      return reply.send({
        data_origin: dataOrigin,
        include_dogfood: dataOrigin === 'internal_dogfood',
        summary: summaryRes.rows[0] ?? null,
        by_context: byContextRes.rows,
        data_quality: dqRes.rows[0] ?? null
      });
    } catch {
      return reply.code(500).send({ error: 'Failed to query analytics data' });
    }
  });

    limited.get('/api/analytics/cohort-segments', {onRequest: requireAnalyticsAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
    if (!store.query) {
      return reply.code(501).send({ error: 'Database query interface not configured' });
    }
    const {data_origin: dataOrigin = 'public_dataset'} = request.query as {data_origin?: unknown};
    if (typeof dataOrigin !== 'string' || !listenDataOrigins.has(dataOrigin)) {
      return reply.code(400).send({error: 'Invalid dataset data_origin'});
    }

    const manifestSql = `
      SELECT
        dataset_id,
        dump_source_name,
        data_origin,
        source_name,
        source_license,
        downloaded_at,
        observation_start_at,
        observation_end_at,
        total_raw_lines,
        valid_listens_count,
        duplicate_lines_count,
        rejected_lines_count,
        public_sample,
        ROUND(100.0 * mbid_mapped_count / NULLIF(valid_listens_count, 0), 2)::float AS recording_mbid_coverage_pct,
        ROUND(100.0 * artist_mbid_mapped_count / NULLIF(valid_listens_count, 0), 2)::float AS artist_mbid_coverage_pct
      FROM dw.lb_dataset_manifests
      WHERE data_origin = $1
        AND ($1 <> 'public_dataset' OR public_sample->>'portfolio_sample_ready' = 'true')
      ORDER BY imported_at DESC, dataset_id
      LIMIT 1;
    `;

    const cohortsSql = `
      SELECT
        cohort_week::text AS cohort_week,
        total_cohort_users,
        n_eligible_14d_users,
        n_right_censored_excluded,
        n_returned_w1_users,
        CASE
          WHEN $2 = 'public_dataset' AND n_eligible_14d_users < 30 THEN NULL
          ELSE w1_return_rate_pct
        END AS w1_return_rate_pct,
        CASE
          WHEN $2 = 'public_dataset' AND n_eligible_14d_users < 30 THEN 'withheld'
          ELSE 'measured'
        END AS publication_status
      FROM dw.v_lb_w1_cohort_retention
      WHERE dataset_id = $1 AND data_origin = $2
      ORDER BY cohort_week ASC;
    `;

    const segmentsSql = `
      SELECT
        behavioral_segment,
        COUNT(*)::int AS user_count,
        ROUND(AVG(total_listens)::numeric, 1)::float AS avg_listens,
        ROUND(AVG(recency_days)::numeric, 1)::float AS avg_recency_days,
        ROUND(AVG(artist_diversity_ratio * 100)::numeric, 1)::float AS avg_artist_diversity_pct,
        ROUND(AVG(repeat_listen_ratio * 100)::numeric, 1)::float AS avg_repeat_ratio_pct,
        ROUND(AVG(recording_mbid_coverage_pct)::numeric, 1)::float AS avg_mbid_coverage_pct,
        CASE
          WHEN $2 = 'public_dataset' AND COUNT(*) < 30 THEN 'withheld'
          ELSE 'measured'
        END AS publication_status
      FROM dw.v_lb_user_behavioral_segments
      WHERE dataset_id = $1 AND data_origin = $2
      GROUP BY behavioral_segment
      HAVING $2 <> 'public_dataset' OR COUNT(*) >= 30
      ORDER BY user_count DESC;
    `;

    try {
      const manifest = (await store.query(manifestSql, [dataOrigin])).rows[0];
      if (!manifest) return reply.send({data_origin: dataOrigin, manifest: null, cohorts: [], segments: []});
      const [cohortsRes, segmentsRes] = await Promise.all([
        store.query(cohortsSql, [manifest.dataset_id, dataOrigin]),
        store.query(segmentsSql, [manifest.dataset_id, dataOrigin])
      ]);

      return reply.send({
        data_origin: dataOrigin,
        manifest,
        cohorts: cohortsRes.rows,
        segments: segmentsRes.rows
      });
    } catch {
      return reply.code(500).send({ error: 'Failed to query cohort & segmentation data' });
    }
  });

    limited.get('/api/analytics/recommender-benchmark', {onRequest: requireAnalyticsAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (request, reply) => {
    if (!store.query) {
      return reply.code(501).send({ error: 'Database query interface not configured' });
    }
    const {data_origin: dataOrigin = 'public_dataset'} = request.query as {data_origin?: unknown};
    if (typeof dataOrigin !== 'string' || !listenDataOrigins.has(dataOrigin)) {
      return reply.code(400).send({error: 'Invalid dataset data_origin'});
    }

    const runSql = `
      SELECT
        run_id,
        r.dataset_id,
        r.data_origin,
        split_timestamp,
        train_listens_count,
        test_listens_count,
        eval_users_count,
        catalog_tracks_count,
        half_life_days,
        daily_cap,
        r.created_at,
        m.source_name,
        m.source_license,
        m.downloaded_at
      FROM dw.recommender_eval_runs r
      JOIN dw.lb_dataset_manifests m ON m.dataset_id = r.dataset_id AND m.data_origin = r.data_origin
      WHERE r.data_origin = $1
        AND ($1 <> 'public_dataset' OR m.public_sample->>'portfolio_sample_ready' = 'true')
      ORDER BY r.created_at DESC, r.run_id
      LIMIT 1;
    `;

    const metricsSql = `
      SELECT
        model_name,
        is_baseline,
        ndcg_at_10,
        catalog_coverage_pct,
        precision_at_10,
        recall_at_10,
        notes
      FROM dw.recommender_eval_metrics
      WHERE run_id = $1
      ORDER BY is_baseline ASC, ndcg_at_10 DESC;
    `;

    try {
      const run = (await store.query(runSql, [dataOrigin])).rows[0];
      if (!run) return reply.send({data_origin: dataOrigin, run_info: null, metrics: []});
      const metricsRes = await store.query(metricsSql, [run.run_id]);

      return reply.send({
        data_origin: dataOrigin,
        run_info: run,
        metrics: metricsRes.rows
      });
    } catch {
      return reply.code(500).send({ error: 'Failed to query recommender benchmark data' });
    }
  });

    limited.get('/api/analytics/catalog-funnel', {onRequest: requireAnalyticsAccess, config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (_request, reply) => {
      const now = Date.now();
      if (catalogFunnelCache && catalogFunnelCache.expiresAt > now) {
        return reply.send(catalogFunnelCache.payload);
      }

      const readJsonReport = async (filename: string): Promise<unknown> => {
        try {
          const raw = await readFile(path.join(reportsDir, filename), 'utf8');
          const parsed: unknown = JSON.parse(raw);
          return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
          return null;
        }
      };

      const [funnel, catalogHealth] = await Promise.all([
        readJsonReport('search_funnel_benchmark.json'),
        readJsonReport('catalog_health_report.json'),
      ]);

      const payload = {
        funnel,
        catalog_health: catalogHealth,
      };
      catalogFunnelCache = {
        payload,
        expiresAt: now + CATALOG_FUNNEL_CACHE_TTL_MS,
      };
      return reply.send(payload);
    });

    limited.get('/api/albums', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_request, reply) => {
      if (!store.query) {
        return reply.send({ data_origin: 'synthetic_fixture', albums: [] });
      }

      try {
        const res = await store.query(
          'SELECT * FROM dw.v_album_analytics ORDER BY release_date DESC'
        );
        const rows = res.rows.map((r: any) => ({ ...r, data_origin: 'synthetic_fixture' }));
        return reply.send({ data_origin: 'synthetic_fixture', albums: rows });
      } catch {
        return reply.send({ data_origin: 'synthetic_fixture', albums: [] });
      }
    });

    limited.get('/api/albums/:id', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!store.query) {
        return reply.code(404).send({ error: 'Album not found' });
      }

      const { id } = request.params as { id: string };
      if (!id || typeof id !== 'string') {
        return reply.code(400).send({ error: 'Invalid album id' });
      }

      const albumSql = 'SELECT * FROM dw.v_album_analytics WHERE release_id = $1 LIMIT 1';
      const tracksSql = `
        SELECT
          rt.release_track_id,
          rt.disc_number,
          rt.track_number,
          rec.recording_id,
          rec.canonical_title AS title,
          rec.artist_name AS artist,
          rec.duration_ms,
          COALESCE(GREATEST(rt.play_count, rec.play_count), 0)::int AS play_count,
          ts.provider,
          ts.provider_track_id,
          ts.source_page_url,
          ts.stream_url,
          ts.artwork_url,
          ts.license_type,
          ts.license_url,
          ts.attribution_text,
          ts.license_checked_at,
          ts.analytics_allowed
        FROM app.release_tracks rt
        JOIN app.recordings rec ON rec.recording_id = rt.recording_id
        LEFT JOIN LATERAL (
          SELECT * FROM app.playable_tracks pt
          WHERE pt.recording_id = rec.recording_id
          ORDER BY pt.license_checked_at DESC, pt.source_id
          LIMIT 1
        ) ts ON TRUE
        WHERE rt.release_id = $1
        ORDER BY rt.disc_number ASC, rt.track_number ASC;
      `;

      try {
        const [albumRes, tracksRes] = await Promise.all([
          store.query(albumSql, [id]),
          store.query(tracksSql, [id])
        ]);

        if (albumRes.rows.length === 0) {
          return reply.code(404).send({ error: 'Album not found' });
        }

        return reply.send({
          data_origin: 'synthetic_fixture',
          album: {
            ...albumRes.rows[0],
            data_origin: 'synthetic_fixture',
            tracks: tracksRes.rows.map((row) => {
              const track = row.provider ? toReviewedTrack(row) : null;
              return {
                release_track_id: row.release_track_id, disc_number: row.disc_number, track_number: row.track_number,
                recording_id: row.recording_id, title: row.title, artist: row.artist, duration_ms: row.duration_ms, play_count: row.play_count,
                provider: track?.provider ?? null, provider_track_id: track ? row.provider_track_id : null,
                source_page_url: track?.source_url ?? null, stream_url: track?.stream_url ?? null,
                artwork_url: track?.artwork_url ?? null, license_type: track?.license_type ?? null,
                license_url: track?.license_url ?? null, attribution_text: track?.attribution_text ?? null,
                license_checked_at: track?.license_checked_at ?? null, analytics_allowed: track?.analytics_allowed === true
              };
            })
          }
        });
      } catch {
        return reply.code(404).send({ error: 'Album not found' });
      }
    });
  });
  return app;
}
