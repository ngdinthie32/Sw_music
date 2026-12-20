import type { Track } from '@swmusic/contracts';
import type { OptionalOnlineAlbumItem } from './adapters/optionalSearchAdapter';

export type DbQueryFn = (
  sql: string,
  params?: any[],
) => Promise<{ rows: any[]; rowCount?: number | null }>;

export const YT_SEARCH_PG_MIN_TTL_HOURS = 24;
export const YT_SEARCH_PG_MAX_TTL_HOURS = 168;
export const YT_SEARCH_PG_DEFAULT_TTL_HOURS = 168;
export const YT_SEARCH_PG_EMPTY_TTL_HOURS = 24;
// Leave whitespace headroom below PostgreSQL jsonb::text CHECK caps (65_536 / 32_768 bytes)
export const YT_SEARCH_PG_MAX_ITEMS_BYTES = 56_000;
export const YT_SEARCH_PG_MAX_ALBUMS_BYTES = 28_000;
export const YT_SEARCH_PG_DEFAULT_MAX_ROWS = 5_000;
export const YT_SEARCH_PG_DEFAULT_PRUNE_BATCH = 500;

export function resolveYoutubeSearchCacheTtlHours(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = Number.parseInt(env.YT_SEARCH_CACHE_TTL_HOURS ?? '', 10);
  if (!Number.isFinite(raw)) return YT_SEARCH_PG_DEFAULT_TTL_HOURS;
  return Math.min(YT_SEARCH_PG_MAX_TTL_HOURS, Math.max(YT_SEARCH_PG_MIN_TTL_HOURS, raw));
}

export function normalizeYoutubeSearchQuery(rawQuery: string): string {
  return rawQuery
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

export function normalizeYoutubeRegionCode(rawRegion?: string): string {
  const cleaned = (rawRegion ?? 'VN').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) ? cleaned : 'VN';
}

export function buildYoutubeSearchPgCacheKey(
  regionCode: string,
  normalizedQuery: string,
): string {
  const safeRegion = normalizeYoutubeRegionCode(regionCode);
  return `v1:${safeRegion}:${normalizedQuery}`;
}

export function enforceYouTubeTrackCompliance(track: Track): Track {
  return {
    ...track,
    provider: 'youtube',
    streamable: false,
    analytics_allowed: false,
  };
}

function fitJsonArrayUnderByteCap<T>(items: readonly T[], maxBytes: number): { json: string; list: T[] } {
  const copy = [...items];
  while (copy.length > 0) {
    const json = JSON.stringify(copy);
    if (Buffer.byteLength(json, 'utf8') <= maxBytes) {
      return { json, list: copy };
    }
    copy.pop();
  }
  return { json: '[]', list: [] };
}

export async function readYoutubeSearchPgCache(
  queryFn: DbQueryFn | undefined,
  cacheKey: string,
): Promise<{ items: Track[]; albums: OptionalOnlineAlbumItem[] } | null> {
  if (!queryFn || cacheKey.length < 4 || cacheKey.length > 200) return null;
  try {
    const res = await queryFn(
      `UPDATE app.youtube_search_cache
          SET hit_count = hit_count + 1,
              last_accessed_at = now()
        WHERE cache_key = $1
          AND expires_at > now()
      RETURNING items_json, albums_json`,
      [cacheKey],
    );
    const row = res.rows?.[0];
    if (!row || !Array.isArray(row.items_json)) return null;
    const items = (row.items_json as Track[])
      .filter((item): item is Track => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
      .map(enforceYouTubeTrackCompliance);
    const albums = Array.isArray(row.albums_json)
      ? (row.albums_json as OptionalOnlineAlbumItem[])
      : [];
    return { items, albums };
  } catch {
    return null;
  }
}

export async function writeYoutubeSearchPgCache(
  queryFn: DbQueryFn | undefined,
  params: {
    cacheKey: string;
    normalizedQuery: string;
    regionCode: string;
    items: readonly Track[];
    albums: readonly OptionalOnlineAlbumItem[];
    ttlHours: number;
  },
): Promise<void> {
  if (!queryFn) return;
  const { cacheKey, normalizedQuery, items, albums } = params;
  if (!normalizedQuery || cacheKey.length < 4 || cacheKey.length > 200) return;

  const safeRegion = normalizeYoutubeRegionCode(params.regionCode);
  const clampedTtlHours = Math.min(
    YT_SEARCH_PG_MAX_TTL_HOURS,
    Math.max(1, Math.round(params.ttlHours)),
  );
  const compliantItems = items.map(enforceYouTubeTrackCompliance);
  const fittedItems = fitJsonArrayUnderByteCap(compliantItems, YT_SEARCH_PG_MAX_ITEMS_BYTES);
  const fittedAlbums = fitJsonArrayUnderByteCap(albums, YT_SEARCH_PG_MAX_ALBUMS_BYTES);

  try {
    await queryFn(
      `INSERT INTO app.youtube_search_cache (
         cache_key,
         normalized_query,
         region_code,
         items_json,
         albums_json,
         hit_count,
         created_at,
         last_accessed_at,
         expires_at
       )
       VALUES (
         $1,
         $2,
         $3,
         $4::jsonb,
         $5::jsonb,
         0,
         now(),
         now(),
         now() + ($6::int * INTERVAL '1 hour')
       )
       ON CONFLICT (cache_key) DO UPDATE
          SET normalized_query = EXCLUDED.normalized_query,
              region_code = EXCLUDED.region_code,
              items_json = EXCLUDED.items_json,
              albums_json = EXCLUDED.albums_json,
              last_accessed_at = now(),
              expires_at = EXCLUDED.expires_at`,
      [
        cacheKey,
        normalizedQuery.slice(0, 120),
        safeRegion,
        fittedItems.json,
        fittedAlbums.json,
        clampedTtlHours,
      ],
    );
  } catch {
    // Fail-soft if PostgreSQL cache table is temporarily unavailable
  }
}

export async function pruneYoutubeSearchCache(
  queryFn: DbQueryFn | undefined,
  options?: { batchLimit?: number; maxRows?: number },
): Promise<{ expiredDeleted: number; overflowDeleted: number }> {
  if (!queryFn) return { expiredDeleted: 0, overflowDeleted: 0 };
  const batchLimit = Math.max(1, Math.min(5_000, Math.trunc(options?.batchLimit ?? YT_SEARCH_PG_DEFAULT_PRUNE_BATCH)));
  const maxRows = Math.max(1, Math.trunc(options?.maxRows ?? YT_SEARCH_PG_DEFAULT_MAX_ROWS));

  const expiredRes = await queryFn(
    `WITH expired AS (
       SELECT cache_key
         FROM app.youtube_search_cache
        WHERE expires_at <= now()
        ORDER BY expires_at ASC
        LIMIT $1
          FOR UPDATE SKIP LOCKED
     )
     DELETE FROM app.youtube_search_cache target
      USING expired
      WHERE target.cache_key = expired.cache_key`,
    [batchLimit],
  );
  const expiredDeleted = expiredRes.rowCount ?? 0;

  const overflowRes = await queryFn(
    `WITH ranked_keep AS (
       SELECT cache_key
         FROM app.youtube_search_cache
        ORDER BY last_accessed_at DESC, cache_key ASC
        OFFSET $1
        LIMIT $2
          FOR UPDATE SKIP LOCKED
     )
     DELETE FROM app.youtube_search_cache target
      USING ranked_keep
      WHERE target.cache_key = ranked_keep.cache_key`,
    [maxRows, batchLimit],
  );
  const overflowDeleted = overflowRes.rowCount ?? 0;

  return { expiredDeleted, overflowDeleted };
}
