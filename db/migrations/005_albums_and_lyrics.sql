-- db/migrations/005_albums_and_lyrics.sql
BEGIN;

-- 1. Mở rộng cột artist_name và play_count trên bảng Releases và Recordings
ALTER TABLE app.releases
    ADD COLUMN IF NOT EXISTS artist_name TEXT NOT NULL DEFAULT 'Unknown Artist';

ALTER TABLE app.recordings
    ADD COLUMN IF NOT EXISTS artist_name TEXT NOT NULL DEFAULT 'Unknown Artist',
    ADD COLUMN IF NOT EXISTS play_count INT NOT NULL DEFAULT 0 CHECK (play_count >= 0);

ALTER TABLE app.release_tracks
    ADD COLUMN IF NOT EXISTS play_count INT NOT NULL DEFAULT 0 CHECK (play_count >= 0);

-- 2. View Phân tích Album & Hit Concentration Ratio (dw.v_album_analytics)
CREATE OR REPLACE VIEW dw.v_album_analytics AS
WITH album_track_metrics AS (
    SELECT
        r.release_id,
        r.release_title,
        r.artist_name,
        r.release_type,
        r.release_date,
        r.cover_url,
        r.dominant_color_hex,
        COUNT(rt.release_track_id)::int AS total_tracks,
        COALESCE(SUM(rec.duration_ms), 0)::bigint AS total_duration_ms,
        COALESCE(SUM(GREATEST(rt.play_count, rec.play_count)), 0)::bigint AS total_album_plays,
        COALESCE(MAX(GREATEST(rt.play_count, rec.play_count)), 0)::int AS max_track_plays
    FROM app.releases r
    LEFT JOIN app.release_tracks rt ON rt.release_id = r.release_id
    LEFT JOIN app.recordings rec ON rec.recording_id = rt.recording_id
    GROUP BY r.release_id, r.release_title, r.artist_name, r.release_type, r.release_date, r.cover_url, r.dominant_color_hex
),
top_tracks AS (
    SELECT DISTINCT ON (rt.release_id)
        rt.release_id,
        rec.canonical_title AS top_track_title,
        GREATEST(rt.play_count, rec.play_count) AS top_track_plays
    FROM app.release_tracks rt
    JOIN app.recordings rec ON rec.recording_id = rt.recording_id
    ORDER BY rt.release_id, GREATEST(rt.play_count, rec.play_count) DESC, rt.track_number ASC
)
SELECT
    m.release_id,
    m.release_title,
    m.artist_name,
    m.release_type,
    m.release_date,
    m.cover_url,
    m.dominant_color_hex,
    m.total_tracks,
    m.total_duration_ms,
    m.total_album_plays,
    m.max_track_plays,
    t.top_track_title,
    ROUND(
        100.0 * m.max_track_plays / NULLIF(m.total_album_plays, 0),
        2
    )::float AS hit_concentration_ratio_pct,
    CASE
        WHEN m.total_album_plays = 0 THEN 'No Data'
        WHEN (100.0 * m.max_track_plays / m.total_album_plays) >= 50.0 THEN 'Hit-Driven Album (Phụ thuộc bài Hit)'
        WHEN (100.0 * m.max_track_plays / m.total_album_plays) < 35.0 THEN 'Cohesive Album (Nghe liền mạch đồng đều)'
        ELSE 'Balanced Album (Phân bổ cân bằng)'
    END AS concentration_tier
FROM album_track_metrics m
LEFT JOIN top_tracks t ON t.release_id = m.release_id;

COMMIT;
