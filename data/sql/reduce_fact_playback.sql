-- data/sql/reduce_fact_playback.sql
WITH watermark AS (
    SELECT last_received_at - INTERVAL '15 minutes' AS cutoff_time
    FROM dw.etl_watermarks
    WHERE job_name = 'reduce_fact_playback'
),
affected_plays AS (
    SELECT e.play_id
    FROM telemetry.events e
    CROSS JOIN watermark w
    LEFT JOIN dw.fact_playback f ON f.play_id = e.play_id
    WHERE e.received_at >= w.cutoff_time
      AND (f.raw_pruned_at IS NULL OR f.play_id IS NULL)
    UNION
    -- Inactive players send no further events to trigger a replay at the timeout.
    SELECT f.play_id
    FROM dw.fact_playback f
    WHERE f.outcome_status = 'pending'
      AND f.raw_pruned_at IS NULL
      AND f.last_event_received_at < now() - CASE WHEN f.is_started THEN INTERVAL '30 minutes' ELSE INTERVAL '10 minutes' END
      AND EXISTS (SELECT 1 FROM telemetry.events e WHERE e.play_id = f.play_id)
),
play_events AS (
    SELECT
        e.play_id,
        CASE WHEN telemetry.playback_event_origin(e.body) = 'quarantined' THEN 'unknown' ELSE COALESCE(
            NULLIF(e.body->>'analytics_user_key', ''),
            NULLIF(e.body->>'pseudonymous_user_id', ''),
            NULLIF(e.body->>'anonymous_id', ''),
            'unknown'
        ) END AS pseudonymous_user_key,
        COALESCE(NULLIF(e.body->>'provider', ''), 'unknown') AS provider,
        COALESCE(e.body->>'provider_track_id', '') AS provider_track_id,
        telemetry.playback_event_origin(e.body) AS data_origin,
        e.body->>'event_type' AS event_name,
        e.occurred_at,
        e.received_at,
        CASE WHEN jsonb_typeof(e.body->'client_monotonic_ms') = 'number'
            THEN (e.body->>'client_monotonic_ms')::numeric END AS client_monotonic_ms,
        COALESCE(e.body->'payload', '{}'::jsonb) AS payload,
        (
            COALESCE(e.body->'payload'->>'is_internal_dogfood' = 'true', FALSE)
            OR COALESCE(e.body->>'user_group' = 'internal_dogfood', FALSE)
        ) AS is_dogfood
    FROM telemetry.events e
    INNER JOIN affected_plays ap ON e.play_id = ap.play_id
),
aggregated AS (
    SELECT
        pe.play_id,
        CASE WHEN BOOL_OR(pe.data_origin = 'quarantined') THEN 'unknown'
            ELSE MAX(pe.pseudonymous_user_key) END AS pseudonymous_user_key,
        (ARRAY_AGG(pe.provider ORDER BY CASE WHEN pe.event_name = 'play_requested' THEN 0 ELSE 1 END, pe.occurred_at ASC))[1] AS provider,
        (ARRAY_AGG(pe.provider_track_id ORDER BY CASE WHEN pe.event_name = 'play_requested' THEN 0 ELSE 1 END, pe.occurred_at ASC))[1] AS provider_track_id,
        CASE WHEN BOOL_OR(pe.data_origin = 'quarantined') THEN 'quarantined'
            WHEN COUNT(DISTINCT pe.data_origin) = 1 THEN MAX(pe.data_origin)
            ELSE 'unknown' END AS data_origin,
        COALESCE(
            MAX(pe.payload->>'context_type') FILTER (WHERE pe.event_name = 'play_requested'),
            'unknown'
        ) AS context_type,
        MAX(pe.payload->>'context_id') FILTER (WHERE pe.event_name = 'play_requested') AS context_id,
        BOOL_OR(pe.is_dogfood) AS is_internal_dogfood,

        -- Mốc thời gian & Monotonic clock
        MIN(pe.occurred_at) FILTER (WHERE pe.event_name = 'play_requested') AS requested_at,
        MIN(pe.occurred_at) FILTER (WHERE pe.event_name = 'play_started') AS started_at,
        MIN(pe.client_monotonic_ms) FILTER (WHERE pe.event_name = 'play_requested') AS req_mono_ms,
        MIN(pe.client_monotonic_ms) FILTER (WHERE pe.event_name = 'play_started') AS start_mono_ms,
        MAX(pe.occurred_at) FILTER (WHERE pe.event_name IN ('play_ended', 'playback_error', 'play_error')) AS ended_at,
        MAX(pe.received_at) AS last_event_received_at,

        -- Thời lượng bài hát & thời gian nghe thực tế (cumulative_playing_ms)
        COALESCE(
            MAX(CASE WHEN jsonb_typeof(pe.payload->'track_duration_ms') = 'number'
                     AND (pe.payload->>'track_duration_ms')::numeric > 0 AND (pe.payload->>'track_duration_ms')::numeric <= 2147483647
                THEN ROUND((pe.payload->>'track_duration_ms')::numeric)::int END) FILTER (WHERE pe.event_name = 'play_requested'),
            MAX(CASE WHEN jsonb_typeof(pe.payload->'track_duration_ms') = 'number'
                     AND (pe.payload->>'track_duration_ms')::numeric > 0 AND (pe.payload->>'track_duration_ms')::numeric <= 2147483647
                THEN ROUND((pe.payload->>'track_duration_ms')::numeric)::int END)
        ) AS track_duration_ms,
        COALESCE(
            MAX(CASE WHEN jsonb_typeof(pe.payload->'cumulative_playing_ms') = 'number'
                     AND (pe.payload->>'cumulative_playing_ms')::numeric BETWEEN 0 AND 2147483647
                THEN ROUND((pe.payload->>'cumulative_playing_ms')::numeric)::int END),
            0
        ) AS listened_ms,

        -- Cờ trạng thái sự kiện
        BOOL_OR(pe.event_name = 'play_started') AS has_started,
        BOOL_OR(pe.event_name = 'play_ended') AS has_ended,
        BOOL_OR(pe.event_name IN ('playback_error', 'play_error')) AS has_error,

        -- Lý do kết thúc & mã lỗi cuối cùng
        (ARRAY_AGG(pe.payload->>'reason' ORDER BY pe.occurred_at DESC)
            FILTER (WHERE pe.event_name = 'play_ended'))[1] AS end_reason,
        (ARRAY_AGG(pe.payload->>'error_code' ORDER BY pe.occurred_at DESC)
            FILTER (WHERE pe.event_name IN ('playback_error', 'play_error')))[1] AS error_code
    FROM play_events pe
    GROUP BY pe.play_id
),
classified AS (
    SELECT
        a.*,
        -- TTFA monotonic ưu tiên client_monotonic_ms, fallback sang round(epoch * 1000)
        CASE
            WHEN a.has_started AND a.start_mono_ms - a.req_mono_ms BETWEEN 0 AND 2147483647
                THEN (a.start_mono_ms - a.req_mono_ms)::int
            WHEN a.has_started AND EXTRACT(EPOCH FROM (a.started_at - a.requested_at)) * 1000 BETWEEN 0 AND 2147483647
                THEN ROUND(EXTRACT(EPOCH FROM (a.started_at - a.requested_at)) * 1000)::int
            ELSE NULL
        END AS ttfa_ms,

        -- Kiểm tra điều kiện hoàn thành (>= 80% thời lượng)
        CASE
            WHEN a.has_started
                 AND a.track_duration_ms IS NOT NULL
                 AND a.track_duration_ms > 0
                 AND (a.listened_ms::numeric / a.track_duration_ms) >= 0.80
            THEN TRUE
            ELSE FALSE
        END AS calc_completed,

        -- Kiểm tra điều kiện Hard Skip: Chủ động bấm Next/Prev TRƯỚC khi đạt 80% và < min(15s, 20% duration)
        CASE
            WHEN a.has_started
                 AND a.has_ended
                 AND a.end_reason IN ('user_next', 'user_prev', 'user_previous')
                 AND (
                     a.track_duration_ms IS NULL
                     OR (a.listened_ms::numeric / NULLIF(a.track_duration_ms, 0)) < 0.80
                 )
                 AND a.listened_ms < LEAST(15000, COALESCE(0.20 * a.track_duration_ms, 15000))
            THEN TRUE
            ELSE FALSE
        END AS calc_hard_skip
    FROM aggregated a
),
upserted AS (
    INSERT INTO dw.fact_playback (
        play_id,
        pseudonymous_user_key,
        source_id,
        recording_id,
        provider,
        provider_track_id,
        data_origin,
        context_type,
        context_id,
        is_internal_dogfood,
        requested_at,
        started_at,
        ended_at,
        last_event_received_at,
        ttfa_ms,
        listened_ms,
        track_duration_ms,
        end_reason,
        error_code,
        outcome_status,
        is_eligible_attempt,
        is_started,
        is_completed,
        is_hard_skip,
        is_finalized,
        updated_at
    )
    SELECT
        c.play_id,
        c.pseudonymous_user_key,
        ts.source_id,
        ts.recording_id,
        c.provider,
        c.provider_track_id,
        c.data_origin,
        c.context_type,
        c.context_id,
        c.is_internal_dogfood,
        c.requested_at,
        c.started_at,
        c.ended_at,
        c.last_event_received_at,
        c.ttfa_ms,
        c.listened_ms,
        c.track_duration_ms,
        c.end_reason,
        c.error_code,

        -- Phân loại kết cục (Terminal Outcome) theo đúng thứ tự ưu tiên Audit V1
        CASE
            WHEN NOT c.has_started AND c.has_error THEN 'start_error'
            WHEN NOT c.has_started AND c.has_ended AND c.end_reason IN ('track_switched', 'track_changed', 'user_next', 'user_prev', 'user_previous', 'stopped') THEN 'cancelled_before_start'
            WHEN NOT c.has_started AND c.last_event_received_at < now() - INTERVAL '10 minutes' THEN 'censored'
            WHEN NOT c.has_started THEN 'pending'
            WHEN c.calc_completed THEN 'completed'
            WHEN c.has_error THEN 'playback_error'
            WHEN c.calc_hard_skip THEN 'early_skip'
            WHEN c.has_ended THEN 'partial_play'
            WHEN c.last_event_received_at < now() - INTERVAL '30 minutes' THEN 'censored'
            ELSE 'pending'
        END AS outcome_status,

        -- Cờ đủ điều kiện tính mẫu số Attempt (loại bỏ các lượt hủy trước khi kịp start)
        CASE
            WHEN NOT c.has_started AND NOT c.has_error AND c.has_ended AND c.end_reason IN ('track_switched', 'track_changed', 'user_next', 'user_prev', 'user_previous', 'stopped') THEN FALSE
            ELSE TRUE
        END AS is_eligible_attempt,

        c.has_started AS is_started,
        c.calc_completed AS is_completed,
        c.calc_hard_skip AS is_hard_skip,
        (c.has_ended OR c.has_error OR c.calc_completed) AS is_finalized,
        now() AS updated_at
    FROM classified c
    LEFT JOIN app.track_sources ts
        ON ts.provider = c.provider AND ts.provider_track_id = c.provider_track_id
    ON CONFLICT (play_id) DO UPDATE SET
        pseudonymous_user_key = EXCLUDED.pseudonymous_user_key,
        source_id = COALESCE(EXCLUDED.source_id, dw.fact_playback.source_id),
        recording_id = COALESCE(EXCLUDED.recording_id, dw.fact_playback.recording_id),
        context_type = EXCLUDED.context_type,
        context_id = EXCLUDED.context_id,
        is_internal_dogfood = EXCLUDED.is_internal_dogfood,
        data_origin = EXCLUDED.data_origin,
        requested_at = COALESCE(EXCLUDED.requested_at, dw.fact_playback.requested_at),
        started_at = COALESCE(EXCLUDED.started_at, dw.fact_playback.started_at),
        ended_at = COALESCE(EXCLUDED.ended_at, dw.fact_playback.ended_at),
        last_event_received_at = GREATEST(dw.fact_playback.last_event_received_at, EXCLUDED.last_event_received_at),
        ttfa_ms = EXCLUDED.ttfa_ms,
        listened_ms = EXCLUDED.listened_ms,
        track_duration_ms = COALESCE(EXCLUDED.track_duration_ms, dw.fact_playback.track_duration_ms),
        end_reason = COALESCE(EXCLUDED.end_reason, dw.fact_playback.end_reason),
        error_code = COALESCE(EXCLUDED.error_code, dw.fact_playback.error_code),
        outcome_status = EXCLUDED.outcome_status,
        is_eligible_attempt = EXCLUDED.is_eligible_attempt,
        is_started = EXCLUDED.is_started,
        is_completed = EXCLUDED.is_completed,
        is_hard_skip = EXCLUDED.is_hard_skip,
        is_finalized = EXCLUDED.is_finalized,
        updated_at = now()
    RETURNING play_id, last_event_received_at
)
UPDATE dw.etl_watermarks
SET
    last_received_at = GREATEST(
        last_received_at,
        COALESCE(
            (SELECT MAX(last_event_received_at) FROM upserted),
            (SELECT MAX(e.received_at) FROM telemetry.events e CROSS JOIN watermark w WHERE e.received_at >= w.cutoff_time)
        )
    ),
    updated_at = now()
WHERE job_name = 'reduce_fact_playback';
