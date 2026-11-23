CREATE TABLE app.license_policy (
    provider TEXT NOT NULL REFERENCES app.provider_checks(provider) ON DELETE CASCADE,
    license_pattern TEXT NOT NULL CHECK (btrim(license_pattern) <> ''),
    allow_playback BOOLEAN NOT NULL DEFAULT FALSE,
    allow_logging BOOLEAN NOT NULL DEFAULT FALSE,
    note TEXT NOT NULL CHECK (btrim(note) <> ''),
    reviewed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (provider, license_pattern)
);

ALTER TABLE app.license_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE app.provider_checks
    DROP CONSTRAINT provider_checks_provider_check,
    ADD CONSTRAINT provider_checks_provider_check CHECK (provider IN ('audius', 'jamendo', 'local'));

ALTER TABLE app.track_sources
    ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN review_reason TEXT;

UPDATE app.track_sources
SET review_status = 'manual_approved',
    review_reason = 'Approved before migration 007'
WHERE allowed_for_app;

ALTER TABLE app.track_sources
    ADD CONSTRAINT track_sources_review_status_check
        CHECK (review_status IN ('pending', 'auto_approved', 'auto_rejected', 'manual_approved', 'manual_rejected')),
    ADD CONSTRAINT track_sources_rejected_review_check
        CHECK (review_status NOT IN ('auto_rejected', 'manual_rejected') OR NOT allowed_for_app),
    DROP CONSTRAINT approved_source_metadata,
    ADD CONSTRAINT approved_source_metadata CHECK (NOT allowed_for_app OR (
        recording_id IS NOT NULL
        AND capability = 'full_audio'
        AND license_type IS NOT NULL AND btrim(license_type) <> ''
        AND attribution_text IS NOT NULL AND btrim(attribution_text) <> ''
        AND license_checked_at IS NOT NULL
        AND (
            (
                (provider = 'audius' AND provider_track_id ~ '^[a-zA-Z0-9]+$' OR
                 provider = 'jamendo' AND provider_track_id ~ '^[0-9]+$')
                AND stream_url IS NOT NULL AND stream_url ~ '^https://[^[:space:]]+$'
                AND source_page_url IS NOT NULL AND source_page_url ~ '^https://[^[:space:]]+$'
                AND license_url IS NOT NULL AND license_url ~ '^https://[^[:space:]]+$'
            ) OR (
                provider = 'local'
                AND provider_track_id ~ '^[a-f0-9]{64}$'
                AND stream_url IS NOT NULL AND stream_url = '/api/local/stream/' || source_id::text
                AND license_type = 'user-provided'
                AND review_status = 'manual_approved'
            )
        )
    ));

-- Accept local metadata for the future adapter without exposing it via existing online endpoints.
CREATE OR REPLACE VIEW app.playable_tracks WITH (security_invoker = true) AS
SELECT s.source_id, s.recording_id, s.provider, s.provider_track_id,
       s.stream_url, s.source_page_url, s.license_type, s.license_url,
       s.attribution_text, s.license_checked_at, s.artwork_url, s.shelf_id, s.shelf_rank,
       r.canonical_title AS title, r.artist_name AS artist, r.duration_ms,
       s.analytics_allowed AND p.analytics_allowed AS analytics_allowed
FROM app.track_sources s
JOIN app.provider_checks p ON p.provider = s.provider AND p.allowed_for_app
JOIN app.recordings r ON r.recording_id = s.recording_id
WHERE s.provider IN ('audius', 'jamendo') AND s.allowed_for_app AND s.is_active AND s.is_available
  AND s.capability = 'full_audio' AND s.license_url IS NOT NULL AND r.duration_ms > 0;

-- Legacy external/dev events do not establish beta provenance. The authenticated
-- producer must stamp both the production origin and the verified user ID.
CREATE FUNCTION telemetry.playback_event_origin(body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN CASE
    WHEN body->>'play_id' = '8f998d82-1b70-47d7-8893-173ef370c005' THEN 'synthetic_fixture'
    WHEN body->'is_synthetic' = 'true'::jsonb THEN
        CASE WHEN body->>'data_origin' = 'synthetic_fixture' THEN 'synthetic_fixture' ELSE 'synthetic' END
    WHEN body->>'data_origin' IN ('synthetic', 'synthetic_fixture', 'public_dataset') THEN 'unknown'
    WHEN body->>'user_group' = 'internal_dogfood' OR body->'payload'->>'is_internal_dogfood' = 'true'
        THEN 'internal_dogfood'
    WHEN body->>'data_origin' = 'real_beta'
         AND body->>'environment' = 'production'
         AND body->>'user_group' = 'external'
         AND body->'is_synthetic' = 'false'::jsonb
         AND body->>'user_id' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
        THEN 'real_beta'
    ELSE 'unknown'
END;

ALTER TABLE dw.fact_playback
    ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'unknown'
        CHECK (data_origin IN ('unknown', 'real_beta', 'internal_dogfood', 'public_dataset', 'synthetic', 'synthetic_fixture'));

WITH play_origins AS (
    SELECT e.play_id,
           CASE WHEN COUNT(DISTINCT origins.data_origin) = 1 THEN MAX(origins.data_origin) ELSE 'unknown' END AS data_origin
    FROM dw.fact_playback f
    JOIN telemetry.events e ON e.play_id = f.play_id
    CROSS JOIN LATERAL (SELECT telemetry.playback_event_origin(e.body) AS data_origin) origins
    GROUP BY e.play_id
)
UPDATE dw.fact_playback f
SET data_origin = play_origins.data_origin
FROM play_origins
WHERE f.play_id = play_origins.play_id AND f.data_origin IS DISTINCT FROM play_origins.data_origin;

CREATE INDEX idx_fact_playback_data_origin ON dw.fact_playback (data_origin, provider, context_type);

ALTER TABLE dw.lb_dataset_manifests
    ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'unknown'
        CHECK (data_origin IN ('unknown', 'public_dataset', 'synthetic', 'synthetic_fixture')),
    ADD COLUMN source_name TEXT,
    ADD COLUMN source_license TEXT,
    ADD COLUMN downloaded_at TIMESTAMPTZ,
    ADD CONSTRAINT lb_manifest_public_source_evidence CHECK (data_origin <> 'public_dataset' OR (
        source_name IS NOT NULL AND btrim(source_name) <> ''
        AND source_license IS NOT NULL AND btrim(source_license) <> ''
        AND downloaded_at IS NOT NULL
    )),
    ADD CONSTRAINT lb_manifest_dataset_origin_unique UNIQUE (dataset_id, data_origin);

-- This filename and dataset ID identify the checked-in demo import. Leave all
-- other existing manifests unverified until their source is documented.
UPDATE dw.lb_dataset_manifests
SET data_origin = 'synthetic_fixture', source_name = 'SW Music generated fixture'
WHERE dataset_id = 'lb_oct_2026_subset'
  AND dump_source_name = 'listenbrainz_sample.listens'
  AND total_raw_lines = 314;

ALTER TABLE dw.lb_listens
    ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'unknown'
        CHECK (data_origin IN ('unknown', 'public_dataset', 'synthetic', 'synthetic_fixture'));

UPDATE dw.lb_listens listens
SET data_origin = manifests.data_origin
FROM dw.lb_dataset_manifests manifests
WHERE listens.dataset_id = manifests.dataset_id AND listens.data_origin IS DISTINCT FROM manifests.data_origin;

ALTER TABLE dw.lb_listens
    DROP CONSTRAINT lb_listens_dataset_id_fkey,
    ADD CONSTRAINT lb_listens_dataset_origin_fkey FOREIGN KEY (dataset_id, data_origin)
        REFERENCES dw.lb_dataset_manifests (dataset_id, data_origin) ON DELETE CASCADE;

ALTER TABLE dw.recommender_eval_runs
    ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'unknown'
        CHECK (data_origin IN ('unknown', 'public_dataset', 'synthetic', 'synthetic_fixture'));

UPDATE dw.recommender_eval_runs runs
SET data_origin = manifests.data_origin
FROM dw.lb_dataset_manifests manifests
WHERE runs.dataset_id = manifests.dataset_id AND runs.data_origin IS DISTINCT FROM manifests.data_origin;

ALTER TABLE dw.recommender_eval_runs
    DROP CONSTRAINT recommender_eval_runs_dataset_id_fkey,
    ADD CONSTRAINT recommender_runs_dataset_origin_fkey FOREIGN KEY (dataset_id, data_origin)
        REFERENCES dw.lb_dataset_manifests (dataset_id, data_origin) ON DELETE CASCADE;
