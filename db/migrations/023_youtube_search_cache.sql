-- Batch 8D: Persistent YouTube Data API v3 search cache (24h-7d TTL, bounded disk footprint)
CREATE TABLE IF NOT EXISTS app.youtube_search_cache (
  cache_key text PRIMARY KEY CHECK (char_length(cache_key) BETWEEN 4 AND 200),
  normalized_query text NOT NULL CHECK (char_length(normalized_query) BETWEEN 1 AND 120),
  region_code text NOT NULL DEFAULT 'VN' CHECK (region_code ~ '^[A-Z]{2}$'),
  items_json jsonb NOT NULL CHECK (
    jsonb_typeof(items_json) = 'array' AND octet_length(items_json::text) <= 65536
  ),
  albums_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(albums_json) = 'array' AND octet_length(albums_json::text) <= 32768
  ),
  hit_count integer NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_accessed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS youtube_search_cache_expires_idx
  ON app.youtube_search_cache (expires_at);

CREATE INDEX IF NOT EXISTS youtube_search_cache_lru_idx
  ON app.youtube_search_cache (last_accessed_at ASC);

ALTER TABLE app.youtube_search_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app.youtube_search_cache FROM PUBLIC;
