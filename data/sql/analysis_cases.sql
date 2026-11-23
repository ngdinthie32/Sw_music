-- ==============================================================================
-- SW MUSIC — DATA ANALYST CASE STUDIES & ANALYSIS QUERIES
-- ==============================================================================
-- File: data/sql/analysis_cases.sql
-- Description: 3 bộ truy vấn phân tích chuyên sâu giải quyết các bài toán sản phẩm:
--   Case 1: Quay lại W1 và phân khúc hành vi quan sát được
--   Case 2: Mối liên hệ giữa TTFA và Early Skip trong dữ liệu mô phỏng
--   Case 3: Đánh giá Hiệu năng Thuật toán Đề xuất & Đa dạng Danh mục (Serendipity vs Popularity)
-- ==============================================================================

-- ==============================================================================
-- CASE 1: COHORT QUAY LẠI W1
-- ==============================================================================
-- Câu hỏi kinh doanh: 
-- 1. Tỷ lệ quay lại W1 theo tuần nghe đầu được quan sát thay đổi thế nào?
-- 2. Recency, tần suất và đa dạng nghệ sĩ khác nhau thế nào giữa các phân khúc?

-- 1.1. Bảng Cohort Retention theo từng tuần gia nhập, bảo vệ chống rò rỉ Right-Censoring
SELECT
    c.dataset_id, c.data_origin, c.cohort_week,
    c.total_cohort_users AS total_cohort_size,
    c.n_eligible_14d_users AS n_eligible_14d,
    c.n_right_censored_excluded AS n_right_censored,
    c.n_returned_w1_users AS n_returned_w1,
    c.w1_return_rate_pct
FROM dw.v_lb_w1_cohort_retention c
JOIN dw.lb_dataset_manifests m ON m.dataset_id = c.dataset_id AND m.data_origin = c.data_origin
WHERE c.dataset_id = 'lb_synthetic_seeded' AND c.data_origin = 'synthetic'
  AND (c.data_origin <> 'public_dataset' OR m.public_sample->>'portfolio_sample_ready' = 'true')
ORDER BY c.cohort_week;
-- Khi dùng public, đổi cả dataset_id và data_origin. View áp dụng washout 14 ngày và UTC.

-- 1.2. Mô tả phân khúc từ toàn bộ cửa sổ quan sát
SELECT
    behavioral_segment,
    COUNT(*)::int AS total_users,
    ROUND(AVG(total_listens), 1) AS avg_listens_per_user,
    ROUND(AVG(active_days), 1) AS avg_active_days,
    ROUND(AVG(recency_days), 1) AS avg_days_since_last_listen,
    ROUND(AVG(artist_diversity_ratio)::numeric * 100, 1) AS avg_artist_diversity_pct,
    ROUND(AVG(repeat_listen_ratio)::numeric * 100, 1) AS avg_repeat_ratio_pct
FROM dw.v_lb_user_behavioral_segments
WHERE dataset_id = 'lb_synthetic_seeded' AND data_origin = 'synthetic'
GROUP BY behavioral_segment
ORDER BY total_users DESC;


-- ==============================================================================
-- CASE 2: ĐỘ NHẠY TRỄ KHỞI TẠO ÂM THANH (TTFA) ĐẾN TỶ LỆ BỎ BÀI (EARLY SKIP)
-- ==============================================================================
-- Câu hỏi kinh doanh:
-- 1. Tỷ lệ bỏ bài chủ động trước min(15 giây, 20% thời lượng) khác nhau theo nhóm TTFA thế nào?
-- 2. Có sự khác biệt về hiệu năng khởi tạo âm thanh giữa các nhà cung cấp (Audius vs Jamendo vs Local) không?
-- 3. Phân bố cỡ mẫu theo nhóm TTFA có đủ để diễn giải tỷ lệ từng nhóm?

-- 2.1. Đối sánh độ trễ khởi tạo âm thanh (TTFA p50, p90, p95) theo Nhà cung cấp & Bối cảnh phát
WITH active_run AS (
    SELECT run_id, dataset_id, data_origin
    FROM dw.synthetic_run_manifests
    WHERE is_active AND generator_version = 'synthetic-v2' AND dataset_id = 'lb_synthetic_seeded'
    LIMIT 1
)
SELECT
    f.provider,
    f.context_type,
    COUNT(*) AS total_attempts,
    COUNT(*) FILTER (WHERE f.is_started) AS n_started,
    -- Phân vị trễ TTFA
    PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY f.ttfa_ms) AS ttfa_p50_ms,
    PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY f.ttfa_ms) AS ttfa_p90_ms,
    PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY f.ttfa_ms) AS ttfa_p95_ms,
    -- Tỷ lệ lỗi khởi tạo
    ROUND(100.0 * COUNT(*) FILTER (WHERE f.outcome_status = 'start_error') / NULLIF(COUNT(*), 0), 2) AS start_error_rate_pct,
    -- Tỷ lệ hoàn tất phiên nghe
    ROUND(100.0 * COUNT(*) FILTER (WHERE f.is_completed) / NULLIF(COUNT(*) FILTER (WHERE f.is_started), 0), 2) AS completion_rate_pct,
    -- Tỷ lệ bỏ bài chủ động trước min(15 giây, 20% thời lượng)
    ROUND(100.0 * COUNT(*) FILTER (WHERE f.is_hard_skip) / NULLIF(COUNT(*) FILTER (WHERE f.is_started), 0), 2) AS early_skip_rate_pct
FROM dw.fact_playback f
JOIN active_run r
  ON f.data_origin = r.data_origin
 AND f.context_id LIKE 'synthetic:' || r.run_id::text || ':%'
WHERE f.is_eligible_attempt AND f.is_finalized
GROUP BY f.provider, f.context_type
ORDER BY f.provider, f.context_type;

-- 2.2. Phân nhóm TTFA và tỷ lệ bỏ bài trong kịch bản mô phỏng
WITH active_run AS (
    SELECT run_id, dataset_id, data_origin
    FROM dw.synthetic_run_manifests
    WHERE is_active AND generator_version = 'synthetic-v2' AND dataset_id = 'lb_synthetic_seeded'
    LIMIT 1
),
ttfa_binned AS (
    SELECT
        f.play_id,
        f.ttfa_ms,
        f.is_completed,
        f.is_hard_skip,
        CASE
            WHEN f.ttfa_ms < 800  THEN '1. Rất nhanh (< 800 ms)'
            WHEN f.ttfa_ms < 1500 THEN '2. Chuẩn mực (800 ms - 1.500 ms)'
            WHEN f.ttfa_ms < 2500 THEN '3. Chấp nhận được (1.500 ms - 2.500 ms)'
            WHEN f.ttfa_ms < 4000 THEN '4. Chậm (2.500 ms - 4.000 ms)'
            ELSE '5. Rất chậm (≥ 4.000 ms)'
        END AS latency_bucket
    FROM dw.fact_playback f
    JOIN active_run r
      ON f.data_origin = r.data_origin
     AND f.context_id LIKE 'synthetic:' || r.run_id::text || ':%'
    WHERE f.is_started = true
      AND f.is_finalized = true
      AND f.ttfa_ms IS NOT NULL
)
SELECT
    latency_bucket,
    COUNT(*) AS session_count,
    ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct_of_all_sessions,
    ROUND(100.0 * COUNT(*) FILTER (WHERE is_completed) / COUNT(*), 2) AS completion_rate_pct,
    ROUND(100.0 * COUNT(*) FILTER (WHERE is_hard_skip) / COUNT(*), 2) AS early_skip_rate_pct,
    ROUND(AVG(ttfa_ms)::numeric, 0) AS avg_actual_ttfa_ms
FROM ttfa_binned
GROUP BY latency_bucket
ORDER BY latency_bucket ASC;


-- ==============================================================================
-- CASE 3: ĐÁNH GIÁ HIỆU NĂNG MÔ HÌNH ĐỀ XUẤT (RECOMMENDER BENCHMARK)
-- ==============================================================================
-- Câu hỏi kinh doanh:
-- 1. Thuật toán Cá nhân hóa theo Thời gian (Time-Decay Taste Profile) có vượt trội so với Top Phổ biến (Popularity)?
-- 2. Tỷ lệ bao phủ danh mục (Catalog Coverage) được cải thiện thế nào khi dùng mô hình cá nhân hóa?
-- 3. Có sự đánh đổi (trade-off) nào giữa độ chính xác (Precision) và độ phủ bài hát (Coverage)?

-- 3.1. Đối chiếu chỉ số mô hình đề xuất từ các đợt đánh giá offline
WITH run_baseline AS (
    SELECT
        run_id,
        COUNT(*) FILTER (WHERE is_baseline) AS baseline_count,
        MAX(CASE WHEN is_baseline THEN model_name END) AS baseline_model_name,
        MAX(CASE WHEN is_baseline THEN ndcg_at_10 END) AS baseline_ndcg,
        MAX(CASE WHEN is_baseline THEN catalog_coverage_pct END) AS baseline_coverage,
        CASE
            WHEN COUNT(*) FILTER (WHERE is_baseline) = 1 THEN 'valid_single_baseline'
            WHEN COUNT(*) FILTER (WHERE is_baseline) = 0 THEN 'missing_baseline'
            ELSE 'multiple_baselines_ambiguous'
        END AS baseline_audit_status
    FROM dw.recommender_eval_metrics
    GROUP BY run_id
)
SELECT
    r.dataset_id,
    r.data_origin,
    r.eval_users_count,
    r.catalog_tracks_count,
    m.model_name,
    m.is_baseline,
    b.baseline_audit_status,
    m.ndcg_at_10,
    m.catalog_coverage_pct,
    m.precision_at_10,
    m.recall_at_10,
    -- Tính % cải thiện (Lift) của mô hình so với Baseline chuẩn
    CASE
        WHEN b.baseline_audit_status <> 'valid_single_baseline' THEN NULL
        WHEN b.baseline_ndcg IS NULL OR b.baseline_ndcg = 0 THEN NULL
        ELSE ROUND(((m.ndcg_at_10 - b.baseline_ndcg) / b.baseline_ndcg * 100)::numeric, 2)
    END AS ndcg_lift_pct,
    CASE
        WHEN b.baseline_audit_status <> 'valid_single_baseline' THEN NULL
        WHEN b.baseline_coverage IS NULL OR b.baseline_coverage = 0 THEN NULL
        ELSE ROUND(((m.catalog_coverage_pct - b.baseline_coverage) / b.baseline_coverage * 100)::numeric, 2)
    END AS coverage_lift_pct
FROM dw.recommender_eval_runs r
JOIN dw.recommender_eval_metrics m ON m.run_id = r.run_id
JOIN run_baseline b ON b.run_id = r.run_id
ORDER BY r.created_at DESC, m.is_baseline DESC;

-- CASE 4: ĐỐI SOÁT KỊCH BẢN MÔ PHỎNG
-- Lệnh data:validate:synthetic tạo ước lượng theo tài khoản, CI và power.
-- Truy vấn này truy vết cấu hình cài sẵn và số liệu thực thu qua reducer.
SELECT dataset_id, run_id, generator_version, config, ground_truth,
       observed_dq, output_sha256
FROM dw.synthetic_run_manifests
WHERE is_active
ORDER BY dataset_id;
