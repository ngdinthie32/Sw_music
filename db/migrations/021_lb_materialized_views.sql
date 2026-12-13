-- db/migrations/021_lb_materialized_views.sql
-- Convert ListenBrainz cohort & behavioral segmentation views to Materialized Views
-- backed by UNIQUE indexes for REFRESH MATERIALIZED VIEW CONCURRENTLY, while keeping
-- dw.v_lb_w1_cohort_retention and dw.v_lb_user_behavioral_segments as thin compatibility views.
-- Note: PostgreSQL does not support ENABLE ROW LEVEL SECURITY on Materialized Views;
-- access is locked down via REVOKE ALL ... FROM PUBLIC.

DROP VIEW IF EXISTS dw.v_lb_w1_cohort_retention;
DROP VIEW IF EXISTS dw.v_lb_user_behavioral_segments;
DROP MATERIALIZED VIEW IF EXISTS dw.mv_lb_w1_cohort_retention;
DROP MATERIALIZED VIEW IF EXISTS dw.mv_lb_user_behavioral_segments;

-- 1. Materialized View: W1 Observed-Return Cohort (14-day / 336h observation window)
CREATE MATERIALIZED VIEW dw.mv_lb_w1_cohort_retention AS
WITH user_first_seen AS (
    SELECT
        l.dataset_id,
        l.pseudonymous_user_key,
        MIN(l.listened_at) AS first_listen_at,
        DATE_TRUNC('week', MIN(l.listened_at) AT TIME ZONE 'UTC')::date AS cohort_week,
        l.data_origin
    FROM dw.lb_listens l
    GROUP BY l.dataset_id, l.pseudonymous_user_key, l.data_origin
),
user_w1_eval AS (
    SELECT
        u.dataset_id,
        u.pseudonymous_user_key,
        u.cohort_week,
        u.first_listen_at,
        m.observation_end_at,
        u.data_origin,
        (u.first_listen_at + INTERVAL '336 hours' <= m.observation_end_at) AS is_eligible_14d,
        EXISTS (
            SELECT 1
            FROM dw.lb_listens l2
            WHERE l2.dataset_id = u.dataset_id
              AND l2.data_origin = u.data_origin
              AND l2.pseudonymous_user_key = u.pseudonymous_user_key
              AND l2.listened_at >= u.first_listen_at + INTERVAL '168 hours'
              AND l2.listened_at <  u.first_listen_at + INTERVAL '336 hours'
        ) AS returned_in_w1
    FROM user_first_seen u
    INNER JOIN dw.lb_dataset_manifests m ON m.dataset_id = u.dataset_id AND m.data_origin = u.data_origin
    WHERE u.cohort_week IS NOT NULL
      AND (
          u.data_origin <> 'public_dataset'
          OR (m.public_sample IS NOT NULL AND u.first_listen_at >= m.observation_start_at + INTERVAL '336 hours')
      )
)
SELECT
    dataset_id,
    cohort_week,
    COUNT(*)::int AS total_cohort_users,
    COUNT(*) FILTER (WHERE is_eligible_14d)::int AS n_eligible_14d_users,
    COUNT(*) FILTER (WHERE NOT is_eligible_14d)::int AS n_right_censored_excluded,
    COUNT(*) FILTER (WHERE is_eligible_14d AND returned_in_w1)::int AS n_returned_w1_users,
    ROUND(
        100.0 * COUNT(*) FILTER (WHERE is_eligible_14d AND returned_in_w1)
        / NULLIF(COUNT(*) FILTER (WHERE is_eligible_14d), 0),
        2
    )::float AS w1_return_rate_pct,
    data_origin
FROM user_w1_eval
WHERE cohort_week IS NOT NULL
GROUP BY dataset_id, cohort_week, data_origin;

CREATE UNIQUE INDEX idx_mv_lb_w1_cohort_retention_unique
    ON dw.mv_lb_w1_cohort_retention (dataset_id, data_origin, cohort_week);

-- 2. Materialized View: Listener Behavioral Segments
CREATE MATERIALIZED VIEW dw.mv_lb_user_behavioral_segments AS
WITH user_metrics AS (
    SELECT
        l.dataset_id,
        l.pseudonymous_user_key,
        m.observation_end_at,
        COUNT(*)::int AS total_listens,
        COUNT(DISTINCT l.listened_date)::int AS active_days,
        COUNT(DISTINCT l.artist_key)::int AS distinct_artists,
        COUNT(DISTINCT l.recording_key)::int AS distinct_recordings,
        MAX(l.listened_at) AS last_listen_at,
        GREATEST(
            0,
            EXTRACT(DAY FROM (m.observation_end_at - MAX(l.listened_at)))::int
        ) AS recency_days,
        ROUND(
            COUNT(DISTINCT l.artist_key)::numeric / NULLIF(COUNT(*), 0),
            4
        )::float AS artist_diversity_ratio,
        ROUND(
            (COUNT(*) - COUNT(DISTINCT l.recording_key))::numeric / NULLIF(COUNT(*), 0),
            4
        )::float AS repeat_listen_ratio,
        ROUND(
            100.0 * COUNT(*) FILTER (WHERE l.has_recording_mbid) / NULLIF(COUNT(*), 0),
            2
        )::float AS recording_mbid_coverage_pct,
        l.data_origin
    FROM dw.lb_listens l
    INNER JOIN dw.lb_dataset_manifests m ON m.dataset_id = l.dataset_id AND m.data_origin = l.data_origin
    WHERE l.pseudonymous_user_key IS NOT NULL
    GROUP BY l.dataset_id, l.pseudonymous_user_key, m.observation_end_at, l.data_origin
)
SELECT
    um.dataset_id, um.pseudonymous_user_key, um.observation_end_at,
    um.total_listens, um.active_days, um.distinct_artists, um.distinct_recordings,
    um.last_listen_at, um.recency_days, um.artist_diversity_ratio, um.repeat_listen_ratio,
    um.recording_mbid_coverage_pct,
    CASE
        WHEN um.total_listens >= 10 AND um.recency_days <= 7 AND um.artist_diversity_ratio >= 0.60 AND um.repeat_listen_ratio >= 0.40
            THEN 'Power Enthusiast (High Freq, Diverse & Replay)'
        WHEN um.total_listens >= 10 AND um.recency_days <= 7 AND um.artist_diversity_ratio >= 0.60
            THEN 'Diverse Explorer (High Freq & Broad Taste)'
        WHEN um.total_listens >= 10 AND um.recency_days <= 7 AND um.repeat_listen_ratio >= 0.40
            THEN 'Repeat Loyalist (High Freq & Deep Replay)'
        WHEN um.total_listens >= 10 AND um.recency_days <= 7
            THEN 'Balanced Core (High Freq Regular)'
        WHEN um.recency_days <= 14
            THEN 'Casual Active (Low Freq Recent)'
        ELSE 'Lapsed / Inactive'
    END AS behavioral_segment,
    um.data_origin
FROM user_metrics um;

CREATE UNIQUE INDEX idx_mv_lb_user_behavioral_segments_unique
    ON dw.mv_lb_user_behavioral_segments (dataset_id, data_origin, pseudonymous_user_key);

-- 3. Thin compatibility views & strict privileges
CREATE VIEW dw.v_lb_w1_cohort_retention AS
SELECT * FROM dw.mv_lb_w1_cohort_retention;

CREATE VIEW dw.v_lb_user_behavioral_segments AS
SELECT * FROM dw.mv_lb_user_behavioral_segments;

REVOKE ALL ON dw.mv_lb_w1_cohort_retention, dw.mv_lb_user_behavioral_segments FROM PUBLIC;
REVOKE ALL ON dw.v_lb_w1_cohort_retention, dw.v_lb_user_behavioral_segments FROM PUBLIC;
