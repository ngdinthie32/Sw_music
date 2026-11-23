CREATE TABLE app.provider_checks (
    provider TEXT PRIMARY KEY CHECK (provider IN ('audius', 'jamendo')),
    terms_url TEXT NOT NULL CHECK (terms_url ~ '^https://[^[:space:]]+$'),
    checked_at TIMESTAMPTZ NOT NULL,
    notes TEXT NOT NULL CHECK (btrim(notes) <> ''),
    allowed_for_app BOOLEAN NOT NULL DEFAULT FALSE,
    analytics_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    CHECK (NOT analytics_allowed OR allowed_for_app)
);

ALTER TABLE app.provider_checks ENABLE ROW LEVEL SECURITY;

ALTER TABLE app.track_sources
    ADD COLUMN license_type TEXT,
    ADD COLUMN attribution_text TEXT,
    ADD COLUMN artwork_url TEXT,
    ADD COLUMN allowed_for_app BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN license_checked_at TIMESTAMPTZ,
    ADD COLUMN analytics_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN shelf_id TEXT CHECK (shelf_id IN ('night_session', 'indie_selection')),
    ADD COLUMN shelf_rank INTEGER CHECK (shelf_rank BETWEEN 1 AND 1000),
    ADD CONSTRAINT matching_shelf_fields CHECK ((shelf_id IS NULL) = (shelf_rank IS NULL)),
    ADD CONSTRAINT approved_source_metadata CHECK (NOT allowed_for_app OR (
        (provider = 'audius' AND provider_track_id ~ '^[a-zA-Z0-9]+$' OR
         provider = 'jamendo' AND provider_track_id ~ '^[0-9]+$')
        AND recording_id IS NOT NULL
        AND capability = 'full_audio'
        AND stream_url IS NOT NULL AND stream_url ~ '^https://[^[:space:]]+$'
        AND source_page_url IS NOT NULL AND source_page_url ~ '^https://[^[:space:]]+$'
        AND license_url IS NOT NULL AND license_url ~ '^https://[^[:space:]]+$'
        AND license_type IS NOT NULL AND btrim(license_type) <> ''
        AND attribution_text IS NOT NULL AND btrim(attribution_text) <> ''
        AND license_checked_at IS NOT NULL
    ));

CREATE UNIQUE INDEX track_sources_shelf_rank_idx ON app.track_sources (shelf_id, shelf_rank) WHERE shelf_id IS NOT NULL;

CREATE VIEW app.playable_tracks WITH (security_invoker = true) AS
SELECT s.source_id, s.recording_id, s.provider, s.provider_track_id,
       s.stream_url, s.source_page_url, s.license_type, s.license_url,
       s.attribution_text, s.license_checked_at, s.artwork_url, s.shelf_id, s.shelf_rank,
       r.canonical_title AS title, r.artist_name AS artist, r.duration_ms,
       s.analytics_allowed AND p.analytics_allowed AS analytics_allowed
FROM app.track_sources s
JOIN app.provider_checks p ON p.provider = s.provider AND p.allowed_for_app
JOIN app.recordings r ON r.recording_id = s.recording_id
WHERE s.allowed_for_app AND s.is_active AND s.is_available
  AND s.capability = 'full_audio' AND s.license_url IS NOT NULL AND r.duration_ms > 0;
