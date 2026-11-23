-- The old album seed wrote provider approvals from fixture metadata.
-- Keep the source rows and album relationships for review and reporting.
WITH legacy_album_sources(provider_track_id, recording_id) AS (
    VALUES
        ('rbJ25aY', 'a1000001-7b02-4c22-b06f-123456789001'::uuid),
        ('purrpleColdCoffee', 'a1000001-7b02-4c22-b06f-123456789002'::uuid),
        ('purrpleMidnightStroll', 'a1000001-7b02-4c22-b06f-123456789003'::uuid),
        ('purrpleSleepingIn', 'a1000001-7b02-4c22-b06f-123456789004'::uuid),
        ('purrpleRainWindow', 'a1000001-7b02-4c22-b06f-123456789005'::uuid),
        ('87GrbyW', 'a2000002-7b02-4c22-b06f-123456789001'::uuid),
        ('shrivlCyberHorizon', 'a2000002-7b02-4c22-b06f-123456789002'::uuid),
        ('shrivlDigitalSunset', 'a2000002-7b02-4c22-b06f-123456789003'::uuid),
        ('shrivlRetroPulse', 'a2000002-7b02-4c22-b06f-123456789004'::uuid)
)
UPDATE app.track_sources AS source
SET allowed_for_app = false, analytics_allowed = false, review_status = 'pending',
    review_reason = 'Legacy album fixture requires independent source review'
FROM legacy_album_sources AS legacy
WHERE source.provider = 'audius'
    AND source.provider_track_id = legacy.provider_track_id
    AND source.recording_id = legacy.recording_id
    AND source.review_status = 'manual_approved'
    AND source.review_reason = 'Curated album track';

-- Restore the credits that the seed copied from its fictional album artists.
-- The creator names are from the two Audius track API records.
WITH known_credits(provider_track_id, recording_id, title, fixture_artist, creator) AS (
    VALUES
        ('rbJ25aY', 'a1000001-7b02-4c22-b06f-123456789001'::uuid,
            'Stale Cookies Still Taste Pretty Good', 'Luna Horizon', 'Purrple Cat'),
        ('87GrbyW', 'a2000002-7b02-4c22-b06f-123456789001'::uuid,
            'Elastic Illusions', 'Neon Mirage', 'ShrivL')
), approved_credits AS (
    SELECT source.source_id, known.*
    FROM known_credits AS known
    JOIN app.track_sources AS source USING (provider_track_id, recording_id)
    WHERE source.provider = 'audius' AND source.allowed_for_app
), restored_recordings AS (
    UPDATE app.recordings AS recording
    SET artist_name = credit.creator
    FROM approved_credits AS credit
    WHERE recording.recording_id = credit.recording_id
        AND recording.canonical_title = credit.title
        AND recording.artist_name = credit.fixture_artist
)
UPDATE app.track_sources AS source
SET attribution_text = credit.title || ' — ' || credit.creator || ' · Audius'
FROM approved_credits AS credit
WHERE source.source_id = credit.source_id
    AND source.attribution_text = credit.title || ' — ' || credit.fixture_artist || ' · Audius';
