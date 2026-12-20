import {isIP} from 'node:net';
import type {FastifyInstance} from 'fastify';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const DOCKER_INTERNAL_SERVICE_HOST_RE = /^[a-z0-9-]+$/i;

function isValidIpv4Octet(part: string): boolean {
  if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
  const value = Number(part);
  return value >= 0 && value <= 255;
}

function isPrivateLanIpv4Host(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every(isValidIpv4Octet)) return false;
  const [first, second] = parts.map(Number);
  if (first === 192 && second === 168) return true;
  if (first === 10) return true;
  return first === 172 && second >= 16 && second <= 31;
}

function parseDevWebOrigin(raw: string): {port: string} | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.origin !== raw || parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1' && !isPrivateLanIpv4Host(host)) return null;
  return {port: parsed.port || '80'};
}

export function isDevLanOriginMatch(origin: string, allowed: string): boolean {
  const parsedAllowed = parseDevWebOrigin(allowed);
  if (!parsedAllowed) return false;
  const parsedOrigin = parseDevWebOrigin(origin);
  if (!parsedOrigin) return false;
  return parsedOrigin.port === parsedAllowed.port;
}

export function trustedProxyAddresses(env = process.env): false | string[] {
  const addresses = (env.TRUSTED_PROXY_CIDRS ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  for (const address of addresses) {
    const [ip, prefix, ...rest] = address.split('/');
    const family = isIP(ip);
    if (!family || rest.length || prefix !== undefined && (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (family === 4 ? 32 : 128))) {
      throw new Error('TRUSTED_PROXY_CIDRS must contain trusted proxy IP addresses or non-global CIDRs');
    }
  }
  if (!addresses.length && env.TRUST_PROXY === 'true') throw new Error('Configure TRUSTED_PROXY_CIDRS instead of TRUST_PROXY=true');
  return addresses.length ? addresses : false;
}

export function analyticsAdminIds(env = process.env): Set<string> {
  const ids = (env.ANALYTICS_ADMIN_ACCOUNT_IDS ?? '').split(',').map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (ids.some((id) => !uuid.test(id))) throw new Error('ANALYTICS_ADMIN_ACCOUNT_IDS must contain account UUIDs');
  return new Set(ids);
}

export function isAllowedWebOrigin(origin: string | undefined, allowed: string, production: boolean) {
  return typeof origin === 'string' && (origin === allowed || (!production && isDevLanOriginMatch(origin, allowed)));
}

export function isLocalPeer(address: string | undefined) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

export function registerProductionTransport(app: FastifyInstance) {
  app.addHook('onRequest', async (request, reply) => {
    if (request.protocol === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000');
    } else {
      const localProbe = (request.method === 'GET' || request.method === 'HEAD')
        && (request.routeOptions.url === '/api/health' || request.routeOptions.url === '/api/ready')
        && isLocalPeer(request.raw.socket.remoteAddress) && isLocalPeer(request.ip);
      if (!localProbe) return reply.header('Cache-Control', 'no-store').code(426).send({error: 'https_required'});
    }
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
  });
}

export function assertProductionConfig(env = process.env) {
  if (env.NODE_ENV !== 'production') throw new Error('API start requires NODE_ENV=production. Use npm run dev locally.');
  let origin: URL;
  try {origin = new URL(env.WEB_ORIGIN ?? '');} catch {throw new Error('Set WEB_ORIGIN to the exact HTTPS frontend origin');}
  if (origin.protocol !== 'https:' || origin.origin !== env.WEB_ORIGIN) throw new Error('Set WEB_ORIGIN to the exact HTTPS frontend origin');
  let database: URL;
  try {database = new URL(env.DATABASE_URL ?? '');} catch {throw new Error('Set DATABASE_URL to a dedicated production database connection');}
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || !database.username
      || database.pathname === '' || database.pathname === '/'
      || ['host', 'user', 'password', 'port'].some((key) => database.searchParams.has(key))
      || decodeURIComponent(database.username) === 'swmusic' && decodeURIComponent(database.password) === 'swmusic_local_only') {
    throw new Error('Set DATABASE_URL to a dedicated production database connection');
  }
  const sslModes = database.searchParams.getAll('sslmode');
  const normalizedDbHost = database.hostname.replace(/^\[|\]$/g, '');
  const dockerInternalDatabase =
    env.ALLOW_DOCKER_INTERNAL_DB === 'true'
    && normalizedDbHost.toLowerCase() !== 'localhost'
    && isIP(normalizedDbHost) === 0
    && DOCKER_INTERNAL_SERVICE_HOST_RE.test(normalizedDbHost);
  const localDatabase = isLocalPeer(normalizedDbHost) || database.hostname === 'localhost' || dockerInternalDatabase;
  if (sslModes.length > 1 || (!localDatabase && sslModes[0] !== 'verify-full')) {
    throw new Error('Remote production DATABASE_URL requires sslmode=verify-full');
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0' || env.PGSSLMODE === 'no-verify'
      || localDatabase && (database.searchParams.has('ssl') || sslModes.some((mode) => !['disable', 'verify-full'].includes(mode)))) {
    throw new Error('Production must preserve TLS certificate verification');
  }
  if (env.TELEMETRY_DEV_ENABLED === 'true') throw new Error('Disable TELEMETRY_DEV_ENABLED before starting production');
  if (!trustedProxyAddresses(env)) throw new Error('Set TRUSTED_PROXY_CIDRS for the TLS-terminating reverse proxy');
  analyticsAdminIds(env);
}
