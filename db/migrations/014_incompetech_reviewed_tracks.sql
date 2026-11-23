ALTER TABLE app.provider_checks
    DROP CONSTRAINT provider_checks_provider_check,
    ADD CONSTRAINT provider_checks_provider_check CHECK (provider IN ('audius', 'jamendo', 'local', 'incompetech'));

ALTER TABLE app.track_sources
    DROP CONSTRAINT track_sources_shelf_id_check,
    ADD CONSTRAINT track_sources_shelf_id_check CHECK (shelf_id IN ('night_session', 'indie_selection', 'open_music')),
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
            ) OR (
                provider = 'incompetech'
                AND provider_track_id IN ('USUAN2300003', 'USUAN2300009', 'USUAN2500001', 'USUAN2500002')
                AND stream_url IS NOT NULL AND stream_url = '/music/incompetech/' || provider_track_id || '.mp3'
                AND source_page_url IS NOT NULL
                AND source_page_url = 'https://incompetech.com/music/royalty-free/index.html?isrc=' || provider_track_id
                AND license_url IS NOT NULL AND license_url = 'https://creativecommons.org/licenses/by/4.0/'
                AND license_type = 'CC BY 4.0'
                AND review_status = 'manual_approved'
            )
        )
    ));

CREATE OR REPLACE VIEW app.playable_tracks WITH (security_invoker = true) AS
SELECT s.source_id, s.recording_id, s.provider, s.provider_track_id,
       s.stream_url, s.source_page_url, s.license_type, s.license_url,
       s.attribution_text, s.license_checked_at, s.artwork_url, s.shelf_id, s.shelf_rank,
       r.canonical_title AS title, r.artist_name AS artist, r.duration_ms,
       s.analytics_allowed AND p.analytics_allowed AS analytics_allowed
FROM app.track_sources s
JOIN app.provider_checks p ON p.provider = s.provider AND p.allowed_for_app
JOIN app.recordings r ON r.recording_id = s.recording_id
WHERE s.provider IN ('audius', 'jamendo', 'incompetech') AND s.allowed_for_app AND s.is_active AND s.is_available
  AND s.capability = 'full_audio' AND s.license_url IS NOT NULL AND r.duration_ms > 0;

INSERT INTO app.provider_checks (provider, terms_url, checked_at, notes, allowed_for_app, analytics_allowed)
VALUES ('incompetech', 'https://www.incompetech.com/music/royalty-free/faq.html', '2026-11-18 00:00:00+07',
        'The four individually reviewed original CC BY 4.0 MP3s are served from SW Music with attribution. The project collects consented playback events.', true, true)
ON CONFLICT (provider) DO NOTHING;

INSERT INTO app.license_policy (provider, license_pattern, allow_playback, allow_logging, note, reviewed_at)
VALUES ('incompetech', 'CC BY 4.0', true, true,
        'Playback approval is limited to individually verified and bundled ISRCs.', '2026-11-18 00:00:00+07')
ON CONFLICT (provider, license_pattern) DO NOTHING;

WITH reviewed(isrc, title, duration_ms, rank) AS (
    VALUES
        ('USUAN2500001', 'Cretaceous Dawn', 245064, 1),
        ('USUAN2500002', 'Sauropod Spotting', 225192, 2),
        ('USUAN2300009', 'Galactic Rap', 142028, 3),
        ('USUAN2300003', 'Morning', 153156, 4)
), recordings AS (
    INSERT INTO app.recordings (canonical_title, raw_title, duration_ms, isrc_code, match_status, artist_name)
    SELECT title, title, duration_ms, isrc, 'verified', 'Kevin MacLeod' FROM reviewed
    WHERE NOT EXISTS (
        SELECT 1 FROM app.track_sources WHERE provider = 'incompetech' AND provider_track_id = reviewed.isrc
    )
    RETURNING recording_id, isrc_code
)
INSERT INTO app.track_sources (
    recording_id, provider, provider_track_id, capability, stream_url, source_page_url,
    license_url, license_type, attribution_text, allowed_for_app, license_checked_at,
    analytics_allowed, shelf_id, shelf_rank, review_status, review_reason
)
SELECT recordings.recording_id, 'incompetech', reviewed.isrc, 'full_audio',
       '/music/incompetech/' || reviewed.isrc || '.mp3',
       'https://incompetech.com/music/royalty-free/index.html?isrc=' || reviewed.isrc,
       'https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0',
       reviewed.title || ' — Kevin MacLeod (incompetech.com), CC BY 4.0',
       true, '2026-11-18 00:00:00+07'::timestamptz, true, 'open_music', reviewed.rank,
       'manual_approved', 'Track-specific CC BY 4.0 checked by ISRC. Original file bundled with attribution.'
FROM recordings JOIN reviewed ON reviewed.isrc = recordings.isrc_code;
