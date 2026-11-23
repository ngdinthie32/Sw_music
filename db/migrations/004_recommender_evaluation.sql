-- db/migrations/004_recommender_evaluation.sql
BEGIN;

-- 1. Bảng theo dõi các đợt đánh giá Recommender (Time-Split Metadata)
CREATE TABLE IF NOT EXISTS dw.recommender_eval_runs (
    run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id VARCHAR(64) NOT NULL REFERENCES dw.lb_dataset_manifests(dataset_id) ON DELETE CASCADE,
    split_timestamp TIMESTAMPTZ NOT NULL,
    train_listens_count INT NOT NULL CHECK (train_listens_count >= 0),
    test_listens_count INT NOT NULL CHECK (test_listens_count >= 0),
    eval_users_count INT NOT NULL CHECK (eval_users_count >= 0),
    catalog_tracks_count INT NOT NULL CHECK (catalog_tracks_count >= 0),
    half_life_days FLOAT NOT NULL DEFAULT 14.0,
    daily_cap FLOAT NOT NULL DEFAULT 5.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Bảng lưu trữ chỉ số Benchmark giữa các mô hình (NDCG@10, Coverage, Precision, Recall)
CREATE TABLE IF NOT EXISTS dw.recommender_eval_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES dw.recommender_eval_runs(run_id) ON DELETE CASCADE,
    model_name VARCHAR(64) NOT NULL,
    is_baseline BOOLEAN NOT NULL DEFAULT FALSE,
    ndcg_at_10 FLOAT NOT NULL,
    catalog_coverage_pct FLOAT NOT NULL,
    precision_at_10 FLOAT NOT NULL,
    recall_at_10 FLOAT NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recommender_eval_metrics_run
    ON dw.recommender_eval_metrics (run_id);

-- 3. Bật Row Level Security (RLS) để vượt qua kiểm định db:check
ALTER TABLE dw.recommender_eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dw.recommender_eval_metrics ENABLE ROW LEVEL SECURITY;

COMMIT;
