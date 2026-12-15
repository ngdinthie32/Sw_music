import {randomUUID} from 'node:crypto';
import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {bundledIncompetechStream} from '@swmusic/contracts';
import {isAccountMutationAllowed, readAccountSession, requireAccountScope, type AccountQuery} from './accounts';
import {ALLOWED_ARTWORK_HOSTS} from './artworkProxy';
import {parseProviderTrackId} from './reviewedCatalog';

export const ACCOUNT_PLAYLISTS_PATH = '/api/account/playlists';
export const MAX_PLAYLISTS_PER_ACCOUNT = 100;
export const MAX_ITEMS_PER_PLAYLIST = 500;
export const MAX_PLAYLIST_ITEM_BYTES = 16_384;

const playlistIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$/;
const itemIdPattern = /^[a-zA-Z0-9_-][a-zA-Z0-9:_-]{0,127}$/;
const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/;

export interface StoredPlaylistItem {
  id: string;
  provider: 'youtube' | 'incompetech' | 'audius' | 'jamendo';
  title: string;
  label?: string;
  artist: string;
  artwork_url?: string;
  youtube_id?: string;
  duration_ms: number;
  source_url: string;
  stream_url?: string;
  streamable: boolean;
  license_type?: string;
  license_url?: string;
  attribution_text?: string;
  analytics_allowed: boolean;
  added_at?: number;
}

export interface StoredAccountPlaylist {
  id: string;
  name: string;
  description?: string;
  videos: StoredPlaylistItem[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function boundedSingleLineText(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxChars || [...trimmed].length > maxChars) return undefined;
  return trimmed;
}

function boundedDescription(value: unknown): string | undefined {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return undefined;
  const trimmed = value.trim();
  if (trimmed.length > 500 || [...trimmed].length > 500) return undefined;
  return trimmed;
}

function publicHttpsUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
  } catch {
    return undefined;
  }
  return undefined;
}

function providerHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function isAllowedArtworkHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (ALLOWED_ARTWORK_HOSTS.has(host)) return true;
  return (
    providerHost(host, 'ytimg.com') ||
    providerHost(host, 'ggpht.com') ||
    providerHost(host, 'audius.co') ||
    providerHost(host, 'jamendo.com')
  );
}

function validateArtworkUrl(rawValue: unknown): {ok: true; href?: string} | {ok: false} {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return {ok: true, href: undefined};
  }
  const parsed = publicHttpsUrl(rawValue);
  if (!parsed || !isAllowedArtworkHost(parsed.hostname)) {
    return {ok: false};
  }
  return {ok: true, href: parsed.href};
}

type NormalizedItemResult =
  | {ok: true; item: StoredPlaylistItem; dedupKey: string}
  | {ok: false; reason: 'invalid_item' | 'item_too_large'};

export function normalizeAccountPlaylistItem(value: unknown): NormalizedItemResult {
  if (!isPlainObject(value)) return {ok: false, reason: 'invalid_item'};
  if ('localFile' in value && value.localFile !== undefined) {
    return {ok: false, reason: 'invalid_item'};
  }
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_PLAYLIST_ITEM_BYTES) {
    return {ok: false, reason: 'item_too_large'};
  }

  const rawId = typeof value.id === 'string' ? value.id.trim() : '';
  if (!rawId || rawId.startsWith('local:') || !itemIdPattern.test(rawId)) {
    return {ok: false, reason: 'invalid_item'};
  }

  const artworkCheck = validateArtworkUrl(value.artwork_url);
  if (!artworkCheck.ok) return {ok: false, reason: 'invalid_item'};

  const title = boundedSingleLineText(value.title ?? value.label, 240);
  const label = value.label !== undefined ? boundedSingleLineText(value.label, 240) : undefined;
  if (!title) return {ok: false, reason: 'invalid_item'};

  const rawDuration = value.duration_ms;
  const durationMs =
    rawDuration === undefined
      ? 210_000
      : typeof rawDuration === 'number' && Number.isInteger(rawDuration) && rawDuration > 0 && rawDuration <= 86_400_000
        ? rawDuration
        : null;
  if (durationMs === null) return {ok: false, reason: 'invalid_item'};

  const rawAddedAt = value.added_at;
  let addedAt: number | undefined;
  if (rawAddedAt !== undefined) {
    if (typeof rawAddedAt !== 'number' || !Number.isFinite(rawAddedAt) || rawAddedAt < 0 || rawAddedAt > 9_999_999_999_999) {
      return {ok: false, reason: 'invalid_item'};
    }
    addedAt = Math.trunc(rawAddedAt);
  }

  const rawYoutubeId = typeof value.youtube_id === 'string' ? value.youtube_id.trim() : '';
  const strippedYtId = rawId.startsWith('yt-') || rawId.startsWith('yt_') ? rawId.slice(3) : rawId;
  const inferredProvider =
    value.provider ?? (youtubeIdPattern.test(rawYoutubeId || strippedYtId) ? 'youtube' : undefined);

  if (inferredProvider === 'youtube') {
    const videoId = rawYoutubeId || strippedYtId;
    if (!youtubeIdPattern.test(videoId)) return {ok: false, reason: 'invalid_item'};
    if (value.stream_url !== undefined && value.stream_url !== null && value.stream_url !== '') {
      return {ok: false, reason: 'invalid_item'};
    }
    const artist =
      value.artist === undefined || value.artist === ''
        ? 'YouTube'
        : boundedSingleLineText(value.artist, 240);
    if (!artist) return {ok: false, reason: 'invalid_item'};

    const item: StoredPlaylistItem = {
      id: videoId,
      provider: 'youtube',
      youtube_id: videoId,
      title,
      ...(label ? {label} : {label: title}),
      artist,
      artwork_url: artworkCheck.href ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration_ms: durationMs,
      source_url: `https://www.youtube.com/watch?v=${videoId}`,
      streamable: false,
      analytics_allowed: false,
      ...(addedAt !== undefined ? {added_at: addedAt} : {}),
    };
    if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_PLAYLIST_ITEM_BYTES) {
      return {ok: false, reason: 'item_too_large'};
    }
    return {ok: true, item, dedupKey: `yt:${videoId}`};
  }

  const artist = boundedSingleLineText(value.artist, 240);
  if (!artist) return {ok: false, reason: 'invalid_item'};

  if (inferredProvider === 'incompetech') {
    if (!/^incompetech:USUAN\d{7}$/.test(rawId)) return {ok: false, reason: 'invalid_item'};
    const isrc = rawId.slice('incompetech:'.length);
    const bundledPath = bundledIncompetechStream(isrc);
    let streamUrl: string | undefined;
    if (value.stream_url === undefined || value.stream_url === null || value.stream_url === '') {
      streamUrl = bundledPath;
    } else if (typeof value.stream_url === 'string') {
      const candidate = value.stream_url.trim();
      if (bundledPath && candidate === bundledPath) {
        streamUrl = bundledPath;
      } else {
        const parsedStream = publicHttpsUrl(candidate);
        if (
          parsedStream &&
          parsedStream.hostname === 'incompetech.com' &&
          parsedStream.pathname.startsWith('/music/royalty-free/mp3-royaltyfree/') &&
          parsedStream.pathname.endsWith('.mp3') &&
          !parsedStream.pathname.includes('..') &&
          !parsedStream.search
        ) {
          streamUrl = parsedStream.href;
        }
      }
    }
    if (!streamUrl) return {ok: false, reason: 'invalid_item'};

    const item: StoredPlaylistItem = {
      id: rawId,
      provider: 'incompetech',
      title,
      ...(label ? {label} : {label: title}),
      artist,
      ...(artworkCheck.href ? {artwork_url: artworkCheck.href} : {}),
      duration_ms: durationMs,
      source_url: `https://incompetech.com/music/royalty-free/index.html?isrc=${isrc}`,
      stream_url: streamUrl,
      streamable: true,
      license_type: 'CC BY 4.0',
      license_url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution_text: `${title} — ${artist} (incompetech.com), CC BY 4.0`,
      analytics_allowed: value.analytics_allowed === true,
      ...(addedAt !== undefined ? {added_at: addedAt} : {}),
    };
    if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_PLAYLIST_ITEM_BYTES) {
      return {ok: false, reason: 'item_too_large'};
    }
    return {ok: true, item, dedupKey: `id:${item.id}`};
  }

  if (inferredProvider !== 'audius' && inferredProvider !== 'jamendo') {
    return {ok: false, reason: 'invalid_item'};
  }

  const providerId = parseProviderTrackId(inferredProvider, rawId);
  const parsedStream = publicHttpsUrl(value.stream_url);
  if (!providerId || !parsedStream) return {ok: false, reason: 'invalid_item'};

  if (inferredProvider === 'audius') {
    if (!providerHost(parsedStream.hostname.toLowerCase(), 'audius.co')) {
      return {ok: false, reason: 'invalid_item'};
    }
  } else if (!parsedStream.hostname.toLowerCase().endsWith('.jamendo.com')) {
    return {ok: false, reason: 'invalid_item'};
  }

  let sourceHref: string;
  if (value.source_url !== undefined && value.source_url !== null && value.source_url !== '') {
    const parsedSource = publicHttpsUrl(value.source_url);
    if (!parsedSource) return {ok: false, reason: 'invalid_item'};
    if (
      inferredProvider === 'audius' &&
      (parsedSource.hostname !== 'audius.co' || parsedSource.pathname.split('/').filter(Boolean).length < 2)
    ) {
      return {ok: false, reason: 'invalid_item'};
    }
    if (
      inferredProvider === 'jamendo' &&
      (parsedSource.hostname !== 'www.jamendo.com' ||
        parsedSource.pathname.split('/').slice(1, 3).join('/') !== `track/${providerId}`)
    ) {
      return {ok: false, reason: 'invalid_item'};
    }
    parsedSource.search = '';
    parsedSource.hash = '';
    sourceHref = parsedSource.href;
  } else if (inferredProvider === 'jamendo') {
    sourceHref = `https://www.jamendo.com/track/${providerId}`;
  } else {
    return {ok: false, reason: 'invalid_item'};
  }

  const domain = inferredProvider === 'audius' ? 'audius.co' : 'jamendo.com';
  const license = publicHttpsUrl(value.license_url);
  const licenseType = boundedSingleLineText(value.license_type, 120);
  const attribution = boundedSingleLineText(value.attribution_text, 520);
  const officialLicense =
    license &&
    ((license.hostname === 'creativecommons.org' && /^\/(licenses|publicdomain)\//.test(license.pathname)) ||
      (inferredProvider === 'audius' && providerHost(license.hostname, domain)));
  if (license) {
    license.search = '';
    license.hash = '';
  }

  const canonicalId = inferredProvider === 'jamendo' ? `jamendo:${providerId}` : providerId;
  const item: StoredPlaylistItem = {
    id: canonicalId,
    provider: inferredProvider,
    title,
    ...(label ? {label} : {label: title}),
    artist,
    ...(artworkCheck.href ? {artwork_url: artworkCheck.href} : {}),
    duration_ms: durationMs,
    source_url: sourceHref,
    stream_url: parsedStream.href,
    streamable: true,
    ...(officialLicense && licenseType ? {license_type: licenseType, license_url: license.href} : {}),
    ...(attribution ? {attribution_text: attribution} : {}),
    analytics_allowed: value.analytics_allowed === true,
    ...(addedAt !== undefined ? {added_at: addedAt} : {}),
  };

  if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_PLAYLIST_ITEM_BYTES) {
    return {ok: false, reason: 'item_too_large'};
  }
  return {ok: true, item, dedupKey: `id:${item.id}`};
}

function normalizeItemsArray(
  rawList: unknown,
):
  | {ok: true; items: StoredPlaylistItem[]}
  | {ok: false; status: 400 | 409; error: string; message: string} {
  if (!Array.isArray(rawList)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_playlist',
      message: 'Danh sách bài hát trong playlist không hợp lệ.',
    };
  }
  if (rawList.length > MAX_ITEMS_PER_PLAYLIST) {
    return {
      ok: false,
      status: 409,
      error: 'playlist_items_limit',
      message: 'Mỗi danh sách phát tối đa 500 bài hát.',
    };
  }

  const items: StoredPlaylistItem[] = [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    const res = normalizeAccountPlaylistItem(entry);
    if (!res.ok) {
      return res.reason === 'item_too_large'
        ? {
            ok: false,
            status: 400,
            error: 'playlist_item_too_large',
            message: 'Dữ liệu bài hát vượt quá giới hạn 16 KB.',
          }
        : {
            ok: false,
            status: 400,
            error: 'invalid_playlist_item',
            message: 'Bài hát hoặc nguồn nhạc trong danh sách phát không hợp lệ.',
          };
    }
    if (!seen.has(res.dedupKey)) {
      seen.add(res.dedupKey);
      items.push(res.item);
    }
  }
  return {ok: true, items};
}

function formatRowPlaylist(row: {
  id: string;
  name: string;
  description: string | null;
  videos: StoredPlaylistItem[] | null;
}): StoredAccountPlaylist {
  const desc = typeof row.description === 'string' ? row.description.trim() : '';
  return {
    id: row.id,
    name: row.name,
    ...(desc ? {description: desc} : {}),
    videos: Array.isArray(row.videos) ? row.videos : [],
  };
}

async function listAccountPlaylists(accountQuery: AccountQuery, accountId: string): Promise<StoredAccountPlaylist[]> {
  const {rows} = await accountQuery(
    `SELECT
       p.playlist_id AS id,
       p.name,
       p.description,
       COALESCE(
         jsonb_agg(i.track_json ORDER BY i.position ASC) FILTER (WHERE i.position IS NOT NULL),
         '[]'::jsonb
       ) AS videos
     FROM app.account_playlists p
     LEFT JOIN app.account_playlist_items i
       ON i.account_id = p.account_id AND i.playlist_id = p.playlist_id
     WHERE p.account_id = $1
     GROUP BY p.account_id, p.playlist_id, p.name, p.description, p.sort_order, p.created_order
     ORDER BY p.sort_order ASC, p.created_order ASC`,
    [accountId],
  );
  return (rows as Array<{id: string; name: string; description: string | null; videos: StoredPlaylistItem[] | null}>).map(
    formatRowPlaylist,
  );
}

async function readSingleAccountPlaylist(
  accountQuery: AccountQuery,
  accountId: string,
  playlistId: string,
): Promise<StoredAccountPlaylist | null> {
  const {rows} = await accountQuery(
    `SELECT
       p.playlist_id AS id,
       p.name,
       p.description,
       COALESCE(
         jsonb_agg(i.track_json ORDER BY i.position ASC) FILTER (WHERE i.position IS NOT NULL),
         '[]'::jsonb
       ) AS videos
     FROM app.account_playlists p
     LEFT JOIN app.account_playlist_items i
       ON i.account_id = p.account_id AND i.playlist_id = p.playlist_id
     WHERE p.account_id = $1 AND p.playlist_id = $2
     GROUP BY p.account_id, p.playlist_id, p.name, p.description`,
    [accountId, playlistId],
  );
  const row = rows[0] as {id: string; name: string; description: string | null; videos: StoredPlaylistItem[] | null} | undefined;
  return row ? formatRowPlaylist(row) : null;
}

function signInRequired(reply: FastifyReply) {
  return reply.code(401).send({
    error: 'authentication_required',
    message: 'Đăng nhập để xem và quản lý danh sách phát cá nhân.',
  });
}

export function registerAccountPlaylistRoutes(
  app: FastifyInstance,
  query: AccountQuery | undefined,
  allowedOrigin: string,
) {
  type Handler = (
    request: FastifyRequest,
    reply: FastifyReply,
    accountId: string,
    accountQuery: AccountQuery,
  ) => Promise<unknown>;

  const verifiedAccounts = new WeakMap<FastifyRequest, string>();

  // Run CSRF, session, and account-scope checks in preParsing (immediately AFTER @fastify/rate-limit's
  // route-level onRequest hook, and BEFORE Fastify buffers/parses up to 2 MB of JSON body).
  app.addHook('preParsing', async (request, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isAccountMutationAllowed(request, allowedOrigin)) {
      return reply.code(403).send({
        error: 'invalid_origin',
        message: 'Yêu cầu đến từ nguồn không được hỗ trợ.',
      });
    }
    try {
      const user = await readAccountSession(request, query);
      if (!user) return signInRequired(reply);
      if (!requireAccountScope(request, reply, user.id)) return;
      if (!query) throw new Error('Playlists storage unavailable');
      verifiedAccounts.set(request, user.id);
      return payload;
    } catch {
      return reply.code(503).send({
        error: 'playlists_unavailable',
        message: 'Chưa thể truy cập danh sách phát cá nhân. Vui lòng thử lại.',
      });
    }
  });

  const authorized = (handler: Handler) => async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const accountId = verifiedAccounts.get(request);
      if (!accountId) return signInRequired(reply);
      if (!query) throw new Error('Playlists storage unavailable');
      return await handler(request, reply, accountId, query);
    } catch {
      return reply.code(503).send({
        error: 'playlists_unavailable',
        message: 'Chưa thể truy cập danh sách phát cá nhân. Vui lòng thử lại.',
      });
    }
  };

  const readRateConfig = {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}};
  const writeRouteOpts = {
    bodyLimit: 2 * 1024 * 1024,
    config: {rateLimit: {max: 60, timeWindow: '1 minute'}},
  };

  app.setErrorHandler((error, _request, reply) => {
    const status = error && typeof error === 'object' && 'statusCode' in error ? Number(error.statusCode) : undefined;
    if (status === 429) {
      return reply.code(429).send({error: 'rate_limited', message: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.'});
    }
    if (status === 413) {
      return reply.code(413).send({error: 'payload_too_large', message: 'Dữ liệu danh sách phát vượt quá giới hạn cho phép.'});
    }
    if (status === 400 || status === 415) {
      return reply.code(status).send({error: 'invalid_playlist', message: 'Dữ liệu danh sách phát không hợp lệ.'});
    }
    return reply.code(503).send({
      error: 'playlists_unavailable',
      message: 'Chưa thể truy cập danh sách phát cá nhân. Vui lòng thử lại.',
    });
  });

  app.get(
    ACCOUNT_PLAYLISTS_PATH,
    readRateConfig,
    authorized(async (_request, _reply, accountId, accountQuery) => {
      return {playlists: await listAccountPlaylists(accountQuery, accountId)};
    }),
  );

  app.post(
    ACCOUNT_PLAYLISTS_PATH,
    writeRouteOpts,
    authorized(async (request, reply, accountId, accountQuery) => {
      if (!isPlainObject(request.body)) {
        return reply.code(400).send({error: 'invalid_playlist', message: 'Dữ liệu danh sách phát không hợp lệ.'});
      }

      // Batch one-time import from localStorage: { playlists: [...] }
      if ('playlists' in request.body) {
        const rawPlaylists = request.body.playlists;
        if (!Array.isArray(rawPlaylists) || rawPlaylists.length === 0) {
          return reply.code(400).send({error: 'invalid_playlist', message: 'Danh sách import không hợp lệ.'});
        }
        if (rawPlaylists.length > MAX_PLAYLISTS_PER_ACCOUNT) {
          return reply.code(409).send({
            error: 'playlists_limit',
            message: 'Mỗi tài khoản tối đa 100 danh sách phát.',
          });
        }

        const prepared: Array<{id: string; name: string; description: string; videos: StoredPlaylistItem[]}> = [];
        const seenPlaylistIds = new Set<string>();
        for (const entry of rawPlaylists) {
          if (!isPlainObject(entry)) {
            return reply.code(400).send({error: 'invalid_playlist', message: 'Danh sách import không hợp lệ.'});
          }
          const id =
            entry.id === undefined
              ? `pl_${randomUUID().replace(/-/g, '').slice(0, 16)}`
              : typeof entry.id === 'string' && playlistIdPattern.test(entry.id.trim())
                ? entry.id.trim()
                : null;
          const name = boundedSingleLineText(entry.name, 120);
          const description = boundedDescription(entry.description);
          if (!id || !name || description === undefined) {
            return reply.code(400).send({
              error: 'invalid_playlist',
              message: 'Tên danh sách phát từ 1–120 ký tự và mô tả tối đa 500 ký tự.',
            });
          }
          if (seenPlaylistIds.has(id)) continue;
          seenPlaylistIds.add(id);

          const rawItems = entry.videos ?? entry.items ?? [];
          const normalized = normalizeItemsArray(rawItems);
          if (!normalized.ok) {
            return reply.code(normalized.status).send({error: normalized.error, message: normalized.message});
          }
          prepared.push({id, name, description, videos: normalized.items});
        }

        const {rows} = await accountQuery(
          'SELECT app.import_account_playlists($1::uuid, $2::jsonb) AS status',
          [accountId, JSON.stringify(prepared)],
        );
        const status = (rows[0] as {status?: string} | undefined)?.status;
        if (status === 'account_not_found') return signInRequired(reply);
        if (status === 'playlists_limit') {
          return reply.code(409).send({
            error: 'playlists_limit',
            message: 'Mỗi tài khoản tối đa 100 danh sách phát.',
          });
        }
        if (status === 'items_limit') {
          return reply.code(409).send({
            error: 'playlist_items_limit',
            message: 'Mỗi danh sách phát tối đa 500 bài hát.',
          });
        }
        if (status !== 'ok') throw new Error('Import playlists failed');
        return reply.code(200).send({playlists: await listAccountPlaylists(accountQuery, accountId)});
      }

      // Single playlist creation (or Undo restore at index)
      const rawId = request.body.id;
      const playlistId =
        rawId === undefined
          ? `pl_${randomUUID().replace(/-/g, '').slice(0, 16)}`
          : typeof rawId === 'string' && playlistIdPattern.test(rawId.trim())
            ? rawId.trim()
            : null;
      const name = boundedSingleLineText(request.body.name, 120);
      const description = boundedDescription(request.body.description);
      if (!playlistId || !name || description === undefined) {
        return reply.code(400).send({
          error: 'invalid_playlist',
          message: 'Tên danh sách phát phải từ 1 đến 120 ký tự và mô tả tối đa 500 ký tự.',
        });
      }

      const rawIndex = request.body.index;
      let targetIndex: number | null = null;
      if (rawIndex !== undefined) {
        if (typeof rawIndex !== 'number' || !Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > MAX_PLAYLISTS_PER_ACCOUNT) {
          return reply.code(400).send({error: 'invalid_playlist', message: 'Vị trí danh sách phát không hợp lệ.'});
        }
        targetIndex = rawIndex;
      }

      const rawItems = request.body.videos ?? request.body.items ?? [];
      const normalized = normalizeItemsArray(rawItems);
      if (!normalized.ok) {
        return reply.code(normalized.status).send({error: normalized.error, message: normalized.message});
      }

      const {rows} = await accountQuery(
        'SELECT app.save_account_playlist($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::integer) AS status',
        [accountId, playlistId, 'create', name, description, JSON.stringify(normalized.items), targetIndex],
      );
      const status = (rows[0] as {status?: string} | undefined)?.status;
      if (status === 'account_not_found') return signInRequired(reply);
      if (status === 'playlists_limit') {
        return reply.code(409).send({
          error: 'playlists_limit',
          message: 'Mỗi tài khoản tối đa 100 danh sách phát.',
        });
      }
      if (status === 'items_limit') {
        return reply.code(409).send({
          error: 'playlist_items_limit',
          message: 'Mỗi danh sách phát tối đa 500 bài hát.',
        });
      }
      if (status !== 'ok') throw new Error('Playlist save failed');

      const playlist: StoredAccountPlaylist = {
        id: playlistId,
        name,
        ...(description ? {description} : {}),
        videos: normalized.items,
      };
      return reply.code(201).send({playlist});
    }),
  );

  app.patch(
    `${ACCOUNT_PLAYLISTS_PATH}/:id`,
    writeRouteOpts,
    authorized(async (request, reply, accountId, accountQuery) => {
      const {id} = request.params as {id?: unknown};
      if (typeof id !== 'string' || !playlistIdPattern.test(id)) {
        return reply.code(400).send({error: 'invalid_playlist', message: 'Mã danh sách phát không hợp lệ.'});
      }
      if (!isPlainObject(request.body)) {
        return reply.code(400).send({error: 'invalid_playlist', message: 'Dữ liệu cập nhật không hợp lệ.'});
      }

      const hasName = 'name' in request.body && request.body.name !== undefined;
      const hasDesc = 'description' in request.body && request.body.description !== undefined;
      const hasItems =
        ('videos' in request.body && request.body.videos !== undefined) ||
        ('items' in request.body && request.body.items !== undefined);

      if (!hasName && !hasDesc && !hasItems) {
        return reply.code(400).send({error: 'invalid_playlist', message: 'Không có trường cập nhật hợp lệ.'});
      }

      let name: string | null = null;
      if (hasName) {
        const parsedName = boundedSingleLineText(request.body.name, 120);
        if (!parsedName) {
          return reply.code(400).send({
            error: 'invalid_playlist',
            message: 'Tên danh sách phát phải từ 1 đến 120 ký tự.',
          });
        }
        name = parsedName;
      }

      let description: string | null = null;
      if (hasDesc) {
        const parsedDesc = boundedDescription(request.body.description);
        if (parsedDesc === undefined) {
          return reply.code(400).send({
            error: 'invalid_playlist',
            message: 'Mô tả danh sách phát tối đa 500 ký tự.',
          });
        }
        description = parsedDesc;
      }

      let itemsJson: string | null = null;
      if (hasItems) {
        const rawItems = request.body.videos ?? request.body.items;
        const normalized = normalizeItemsArray(rawItems);
        if (!normalized.ok) {
          return reply.code(normalized.status).send({error: normalized.error, message: normalized.message});
        }
        itemsJson = JSON.stringify(normalized.items);
      }

      const {rows} = await accountQuery(
        'SELECT app.save_account_playlist($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::jsonb, NULL) AS status',
        [accountId, id, 'update', name, description, itemsJson],
      );
      const status = (rows[0] as {status?: string} | undefined)?.status;
      if (status === 'account_not_found') return signInRequired(reply);
      if (status === 'not_found') {
        return reply.code(404).send({error: 'playlist_not_found', message: 'Không tìm thấy danh sách phát.'});
      }
      if (status === 'items_limit') {
        return reply.code(409).send({
          error: 'playlist_items_limit',
          message: 'Mỗi danh sách phát tối đa 500 bài hát.',
        });
      }
      if (status !== 'ok') throw new Error('Playlist update failed');

      const updated = await readSingleAccountPlaylist(accountQuery, accountId, id);
      if (!updated) {
        return reply.code(404).send({error: 'playlist_not_found', message: 'Không tìm thấy danh sách phát.'});
      }
      return reply.code(200).send({playlist: updated});
    }),
  );

  app.delete(
    `${ACCOUNT_PLAYLISTS_PATH}/:id`,
    readRateConfig,
    authorized(async (request, reply, accountId, accountQuery) => {
      const {id} = request.params as {id?: unknown};
      if (typeof id !== 'string' || !playlistIdPattern.test(id)) {
        return reply.code(400).send({error: 'invalid_playlist', message: 'Mã danh sách phát không hợp lệ.'});
      }
      const {rows} = await accountQuery(
        'DELETE FROM app.account_playlists WHERE account_id = $1 AND playlist_id = $2 RETURNING playlist_id',
        [accountId, id],
      );
      if (!rows.length) {
        return reply.code(404).send({error: 'playlist_not_found', message: 'Không tìm thấy danh sách phát.'});
      }
      return reply.code(204).send();
    }),
  );
}
