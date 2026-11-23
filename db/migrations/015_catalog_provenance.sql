-- The old Jamendo scaffold contained handwritten track metadata; the
-- operator may review it without these rows appearing in playback.
UPDATE app.track_sources
SET allowed_for_app = false, analytics_allowed = false, review_status = 'pending',
    review_reason = 'Legacy Jamendo scaffold requires live verification'
WHERE provider = 'jamendo'
  AND review_status = 'manual_approved' AND review_reason = 'Verified Jamendo CC Track';

UPDATE telemetry.events
SET body = body || '{"data_origin":"synthetic_fixture"}'::jsonb
WHERE play_id = '8f998d82-1b70-47d7-8893-173ef370c005' AND body->'is_synthetic' = 'true'::jsonb
  AND body->>'data_origin' IS DISTINCT FROM 'quarantined';

CREATE OR REPLACE FUNCTION telemetry.playback_event_origin(body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN CASE
    WHEN body->>'data_origin' = 'quarantined' THEN 'quarantined'
    WHEN body->'is_synthetic' = 'true'::jsonb THEN
        CASE WHEN body->>'data_origin' = 'synthetic_fixture' THEN 'synthetic_fixture' ELSE 'synthetic' END
    WHEN body->>'data_origin' IN ('synthetic', 'synthetic_fixture', 'public_dataset') THEN 'unknown'
    WHEN body->>'data_origin' = 'real_beta'
         AND body->>'environment' = 'production'
         AND body->>'user_group' = 'external'
         AND body->'is_synthetic' = 'false'::jsonb
         AND body->>'analytics_user_key' ~ '^[a-z0-9_-]{1,24}:[a-f0-9]{64}$'
         AND body->>'user_id' IS NULL THEN 'real_beta'
    WHEN body->>'data_origin' = 'internal_dogfood' AND body->>'user_group' = 'internal_dogfood'
        THEN 'internal_dogfood'
    ELSE 'unknown'
END;
