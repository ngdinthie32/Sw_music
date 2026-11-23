ALTER TABLE app.track_sources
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
                AND provider_track_id IN (
                    'USUAN2300003', 'USUAN2300009', 'USUAN2500001', 'USUAN2500002',
                    'USUAN2500003', 'USUAN2300004', 'USUAN2200002', 'USUAN2100030',
                    'USUAN1900030', 'USUAN1500076', 'USUAN1500068', 'USUAN1300012'
                )
                AND stream_url IS NOT NULL AND stream_url = '/music/incompetech/' || provider_track_id || '.mp3'
                AND source_page_url IS NOT NULL
                AND source_page_url = 'https://incompetech.com/music/royalty-free/index.html?isrc=' || provider_track_id
                AND license_url IS NOT NULL AND license_url = 'https://creativecommons.org/licenses/by/4.0/'
                AND license_type = 'CC BY 4.0'
                AND review_status = 'manual_approved'
            )
        )
    ));

WITH reviewed(isrc, title, duration_ms, shelf_rank) AS (
    VALUES
        ('USUAN2500003', 'Dentaneosuchus Hunt', 246504, 5),
        ('USUAN2300004', 'Southern Gothic', 147200, 6),
        ('USUAN2200002', 'Boogie Party', 271752, 7),
        ('USUAN2100030', 'Space Jazz', 369502, 8),
        ('USUAN1900030', 'Study And Relax', 223399, 9),
        ('USUAN1500076', 'Pixelland', 233796, 10),
        ('USUAN1500068', 'The Show Must Be Go', 216059, 11),
        ('USUAN1300012', 'Local Forecast - Elevator', 189205, 12)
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
       true, '2026-11-23 00:00:00+07'::timestamptz, false, 'open_music', reviewed.shelf_rank,
       'manual_approved', 'Track-specific CC BY 4.0 checked by ISRC. Original file bundled with attribution.'
FROM recordings JOIN reviewed ON reviewed.isrc = recordings.isrc_code;
