-- data/sql/dashboard_kpi_views.sql
BEGIN;

DROP VIEW IF EXISTS dw.v_playback_kpi_by_context;

CREATE OR REPLACE VIEW dw.v_playback_kpi_by_context AS
SELECT
    provider,
    context_type,
    data_origin,
    -- 1. Quy mô mẫu & đối soát trạng thái (Tầng tổng quan)
    COUNT(*) AS total_observed_plays,
    COUNT(*) AS total_requested,
    COUNT(*) FILTER (WHERE is_started) AS n_started,
    COUNT(*) FILTER (WHERE outcome_status = 'start_error') AS n_start_error,
    COUNT(*) FILTER (WHERE outcome_status = 'cancelled_before_start') AS n_cancelled_before_start,
    COUNT(*) FILTER (WHERE outcome_status = 'pending') AS n_pending,
    COUNT(*) FILTER (WHERE outcome_status = 'censored' AND NOT is_started) AS n_censored_before_start,
    COUNT(*) FILTER (WHERE outcome_status = 'censored' AND is_started) AS n_censored_after_start,
    COUNT(*) FILTER (WHERE outcome_status = 'censored') AS n_censored,
    COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized) AS n_eligible_attempts,

    -- 2. Start Error Rate (%)
    ROUND(
        100.0 * COUNT(*) FILTER (WHERE outcome_status = 'start_error' AND is_eligible_attempt AND is_finalized)
        / NULLIF(COUNT(*) FILTER (WHERE is_eligible_attempt AND is_finalized), 0),
        2
    ) AS start_error_rate_pct,

    -- 3. TTFA p50 và p95 (ms) kèm mẫu số N có đủ cặp request-start
    COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL) AS n_ttfa_valid,
    COUNT(*) FILTER (WHERE is_started AND ttfa_ms IS NOT NULL) AS n_valid_ttfa,
    PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY ttfa_ms)
        FILTER (WHERE is_started AND ttfa_ms IS NOT NULL) AS ttfa_p50_ms,
    PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY ttfa_ms)
        FILTER (WHERE is_started AND ttfa_ms IS NOT NULL) AS ttfa_p95_ms,

    -- 4. Completion Rate, Early Skip Rate (%) & Censored After Start Rate (%)
    COUNT(*) FILTER (WHERE is_started AND is_finalized) AS n_started_finalized,
    ROUND(
        100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_completed)
        / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
        2
    ) AS completion_rate_pct,
    ROUND(
        100.0 * COUNT(*) FILTER (WHERE is_started AND is_finalized AND is_hard_skip)
        / NULLIF(COUNT(*) FILTER (WHERE is_started AND is_finalized), 0),
        2
    ) AS early_skip_rate_pct,
    ROUND(
        100.0 * COUNT(*) FILTER (WHERE is_started AND outcome_status = 'censored')
        / NULLIF(COUNT(*) FILTER (WHERE is_started), 0),
        2
    ) AS censored_after_start_rate_pct,
    COUNT(*) FILTER (WHERE outcome_status = 'playback_error') AS n_playback_errors_after_start
FROM dw.fact_playback
GROUP BY provider, context_type, data_origin;

REVOKE ALL ON dw.v_playback_kpi_by_context FROM PUBLIC;

COMMIT;
