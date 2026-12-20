import type { FastifyInstance } from 'fastify';
import { isAllowedWebOrigin } from './runtimeConfig';

export const ALLOWED_ARTWORK_HOSTS = new Set<string>([
  'i.ytimg.com',
  'img.youtube.com',
  'upload.wikimedia.org',
  'i.scdn.co',
  'image-cdn-ak.spotifycdn.com',
  'lh3.googleusercontent.com',
  'usercontent.jamendo.com',
  'is1-ssl.mzstatic.com',
  'is2-ssl.mzstatic.com',
  'is3-ssl.mzstatic.com',
  'is4-ssl.mzstatic.com',
  'is5-ssl.mzstatic.com',
]);

export const ALLOWED_ARTWORK_MIMES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const MAX_ARTWORK_BYTES = Math.floor(2.5 * 1024 * 1024); // 2.5 MB
const UPSTREAM_TIMEOUT_MS = 4500;

const LAN_DEV_ORIGIN_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/i;

export function resolveSafeCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigin: string,
  production: boolean,
): string {
  if (requestOrigin) {
    if (isAllowedWebOrigin(requestOrigin, allowedOrigin, production)) {
      return requestOrigin;
    }
    if (!production && LAN_DEV_ORIGIN_RE.test(requestOrigin)) {
      return requestOrigin;
    }
  }
  return allowedOrigin;
}

export function validateArtworkTargetUrl(
  rawUrl: unknown,
): { ok: true; url: URL } | { ok: false; status: 400 | 403; error: string } {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) {
    return { ok: false, status: 400, error: 'invalid_artwork_url' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, status: 400, error: 'invalid_artwork_url' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, status: 400, error: 'https_required' };
  }

  if (parsed.username || parsed.password || parsed.port !== '') {
    return { ok: false, status: 400, error: 'invalid_artwork_url' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_ARTWORK_HOSTS.has(host)) {
    return { ok: false, status: 403, error: 'artwork_host_forbidden' };
  }

  return { ok: true, url: parsed };
}

async function readBoundedImageBuffer(
  response: Response,
  maxBytes: number,
): Promise<{ ok: true; buffer: Buffer } | { ok: false; status: 400 | 413; error: string }> {
  const declaredLenRaw = response.headers.get('content-length');
  if (declaredLenRaw !== null && declaredLenRaw.trim() !== '') {
    const declaredLen = Number(declaredLenRaw);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      try {
        await response.body?.cancel();
      } catch {}
      return { ok: false, status: 413, error: 'artwork_too_large' };
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return { ok: false, status: 413, error: 'artwork_too_large' };
    }
    if (ab.byteLength === 0) {
      return { ok: false, status: 400, error: 'empty_artwork_body' };
    }
    return { ok: true, buffer: Buffer.from(ab) };
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        return { ok: false, status: 413, error: 'artwork_too_large' };
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: 'empty_artwork_body' };
  }

  return { ok: true, buffer: Buffer.concat(chunks, totalBytes) };
}

export function registerArtworkProxyRoutes(
  app: FastifyInstance,
  fetcher: typeof fetch,
  allowedOrigin: string,
  production: boolean,
): void {
  app.get(
    '/api/artwork-proxy',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const corsOrigin = resolveSafeCorsOrigin(request.headers.origin, allowedOrigin, production);
      reply.header('Access-Control-Allow-Origin', corsOrigin);
      reply.header('Vary', 'Origin');

      const { url: rawUrl } = request.query as { url?: unknown };
      const validated = validateArtworkTargetUrl(rawUrl);
      if (!validated.ok) {
        reply.header('Cache-Control', 'no-store');
        return reply.code(validated.status).send({ error: validated.error });
      }

      let upstream: Response;
      try {
        upstream = await fetcher(validated.url.href, {
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'error',
          headers: { Accept: 'image/*' },
        });
      } catch {
        reply.header('Cache-Control', 'no-store');
        return reply.code(502).send({ error: 'artwork_upstream_unreachable' });
      }

      if (upstream.url) {
        const postRedirectCheck = validateArtworkTargetUrl(upstream.url);
        if (!postRedirectCheck.ok) {
          try {
            await upstream.body?.cancel();
          } catch {}
          reply.header('Cache-Control', 'no-store');
          return reply.code(403).send({ error: 'artwork_redirect_forbidden' });
        }
      }

      if (!upstream.ok) {
        try {
          await upstream.body?.cancel();
        } catch {}
        reply.header('Cache-Control', 'no-store');
        const code = upstream.status === 404 ? 404 : 502;
        return reply.code(code).send({ error: 'artwork_upstream_failed' });
      }

      const contentType = (upstream.headers.get('content-type') ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      if (!ALLOWED_ARTWORK_MIMES.has(contentType)) {
        try {
          await upstream.body?.cancel();
        } catch {}
        reply.header('Cache-Control', 'no-store');
        return reply.code(400).send({ error: 'invalid_artwork_mime' });
      }

      try {
        const readResult = await readBoundedImageBuffer(upstream, MAX_ARTWORK_BYTES);
        if (!readResult.ok) {
          reply.header('Cache-Control', 'no-store');
          return reply.code(readResult.status).send({ error: readResult.error });
        }

        reply.header('Content-Type', contentType);
        reply.header('Cache-Control', 'public, max-age=86400');
        reply.header('Content-Security-Policy', "default-src 'none'");
        reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
        return reply.code(200).send(readResult.buffer);
      } catch {
        reply.header('Cache-Control', 'no-store');
        return reply.code(502).send({ error: 'artwork_stream_interrupted' });
      }
    },
  );
}
