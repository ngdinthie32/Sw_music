import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import type {Track} from '@swmusic/contracts';
import {isAccountMutationAllowed, readAccountSession, requireAccountScope, type AccountQuery} from './accounts';
import {parseProviderTrackId} from './reviewedCatalog';

const favoritesPath = '/api/auth/favorites';
const trackIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$/;
const importLimit = 50;

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === key) return (value as Record<string, unknown>)[key];
}

function boundedText(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x1f\x7f]/.test(value)) return;
  return value.trim() || undefined;
}

function publicHttpsUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
  } catch { /* Invalid URLs are omitted from favorites. */ }
}

function providerHost(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

function normalizeFavorite(value: unknown): Track | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const {id, duration_ms: duration, provider = 'audius'} = raw;
  const title = boundedText(raw.title, 240);
  const artist = boundedText(raw.artist, 240);
  const album = boundedText(raw.album, 240);
  if (typeof id !== 'string' || !trackIdPattern.test(id) || !title || !artist ||
      typeof duration !== 'number' || !Number.isInteger(duration) || duration < 0 || duration > 86_400_000) return null;
  const common = {id, title, artist, duration_ms: duration, artwork_url: null, analytics_allowed: false, ...(album ? {album} : {})};

  if (provider === 'youtube') {
    const videoId = raw.youtube_id;
    if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return null;
    return {...common, provider, youtube_id: videoId, streamable: false,
      source_url: `https://www.youtube.com/watch?v=${videoId}`};
  }

  if (duration === 0) return null;
  if (provider === 'incompetech') {
    if (!/^incompetech:USUAN\d{7}$/.test(id)) return null;
    return {...common, provider, streamable: true,
      source_url: `https://incompetech.com/music/royalty-free/index.html?isrc=${id.slice('incompetech:'.length)}`,
      license_type: 'CC BY 4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution_text: `${title} — ${artist} (incompetech.com), CC BY 4.0`};
  }

  if (provider !== 'audius' && provider !== 'jamendo') return null;
  const providerId = parseProviderTrackId(provider, id);
  const source = publicHttpsUrl(raw.source_url);
  if (!providerId || !source) return null;
  if (provider === 'audius' && (source.hostname !== 'audius.co' || source.pathname.split('/').filter(Boolean).length < 2)) return null;
  if (provider === 'jamendo' && (source.hostname !== 'www.jamendo.com' ||
      source.pathname.split('/').slice(1, 3).join('/') !== `track/${providerId}`)) return null;
  source.search = '';
  source.hash = '';
  const domain = provider === 'audius' ? 'audius.co' : 'jamendo.com';
  const artwork = publicHttpsUrl(raw.artwork_url);
  const license = publicHttpsUrl(raw.license_url);
  const licenseType = boundedText(raw.license_type, 120);
  const attribution = boundedText(raw.attribution_text, 520);
  const officialLicense = license && ((license.hostname === 'creativecommons.org' && /^\/(licenses|publicdomain)\//.test(license.pathname)) ||
    (provider === 'audius' && providerHost(license.hostname, domain)));
  if (license) {license.search = ''; license.hash = '';}

  return {
    ...common, id: provider === 'jamendo' ? `jamendo:${providerId}` : providerId, provider, streamable: true, source_url: source.href,
    artwork_url: artwork && providerHost(artwork.hostname, domain) ? artwork.href : null,
    ...(officialLicense && licenseType ? {license_type: licenseType, license_url: license.href} : {}),
    ...(attribution ? {attribution_text: attribution} : {})
  };
}

function signInRequired(reply: FastifyReply) {
  return reply.code(401).send({error: 'authentication_required', message: 'Đăng nhập để xem và lưu bài yêu thích.'});
}

async function addFavorites(reply: FastifyReply, query: AccountQuery, accountId: string, tracks: Track[]) {
  const {rows} = await query('SELECT app.save_account_favorites($1::uuid, $2::jsonb) AS saved', [accountId, JSON.stringify(tracks)]);
  const result = rows[0] as {saved: boolean | null} | undefined;
  if (result?.saved === null) return signInRequired(reply);
  if (result?.saved === false) return reply.code(409).send({
    error: 'favorites_limit', message: 'Danh sách đã đạt giới hạn 1.000 bài. Xóa bớt bài để lưu thêm.'
  });
  if (result?.saved !== true) throw new Error('Favorites write result unavailable');
  return reply.code(204).send();
}

export function registerFavoriteRoutes(app: FastifyInstance, query: AccountQuery | undefined, allowedOrigin: string) {
  type Handler = (request: FastifyRequest, reply: FastifyReply, accountId: string, accountQuery: AccountQuery) => Promise<unknown>;
  const authorized = (handler: Handler) => async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isAccountMutationAllowed(request, allowedOrigin)) {
      return reply.code(403).send({error: 'invalid_origin', message: 'Yêu cầu đến từ nguồn không được hỗ trợ.'});
    }
    try {
      const user = await readAccountSession(request, query);
      if (!user) return signInRequired(reply);
      if (!requireAccountScope(request, reply, user.id)) return;
      if (!query) throw new Error('Favorites storage unavailable');
      return await handler(request, reply, user.id, query);
    } catch {
      return reply.code(503).send({error: 'favorites_unavailable', message: 'Chưa thể truy cập danh sách yêu thích. Vui lòng thử lại.'});
    }
  };
  const invalidTrack = (reply: FastifyReply) => reply.code(400).send({
    error: 'invalid_favorite', message: 'Bài hát hoặc nguồn nhạc chưa hợp lệ để lưu vào tài khoản.'
  });

  const rateConfig = {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}};

  app.get(favoritesPath, rateConfig, authorized(async (_request, _reply, accountId, accountQuery) => {
    const {rows} = await accountQuery(`SELECT track FROM app.account_favorites
      WHERE account_id = $1 ORDER BY added_order`, [accountId]);
    return {tracks: (rows as Array<{track: Track}>).map(({track}) => track)};
  }));

  app.put(favoritesPath, rateConfig, authorized(async (request, reply, accountId, accountQuery) => {
    const track = normalizeFavorite(field(request.body, 'track'));
    if (!track) return invalidTrack(reply);
    return addFavorites(reply, accountQuery, accountId, [track]);
  }));

  app.delete(favoritesPath, rateConfig, authorized(async (request, reply, accountId, accountQuery) => {
    const trackId = field(request.query, 'trackId');
    if (typeof trackId !== 'string' || !trackIdPattern.test(trackId)) return invalidTrack(reply);
    await accountQuery('DELETE FROM app.account_favorites WHERE account_id = $1 AND track_id = $2', [accountId, trackId]);
    return reply.code(204).send();
  }));

  app.post(`${favoritesPath}/import`, rateConfig, authorized(async (request, reply, accountId, accountQuery) => {
    const items = field(request.body, 'tracks');
    if (!Array.isArray(items) || !items.length || items.length > importLimit) return invalidTrack(reply);
    const tracks: Track[] = [];
    for (const item of items) {
      const track = normalizeFavorite(item);
      if (!track) return invalidTrack(reply);
      tracks.push(track);
    }
    return addFavorites(reply, accountQuery, accountId, tracks);
  }));
}
