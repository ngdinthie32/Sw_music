-- db/migrations/003_listenbrainz_cohort_and_segments.sql
BEGIN;

-- 1. Bảng Manifest theo dõi Snapshot / Subset của ListenBrainz Dump
CREATE TABLE IF NOT EXISTS dw.lb_dataset_manifests (
    dataset_id VARCHAR(64) PRIMARY KEY,
    dump_source_name TEXT NOT NULL,
    observation_start_at TIMESTAMPTZ NOT NULL,
    observation_end_at TIMESTAMPTZ NOT NULL,
    total_raw_lines INT NOT NULL DEFAULT 0 CHECK (total_raw_lines >= 0),
    valid_listens_count INT NOT NULL DEFAULT 0 CHECK (valid_listens_count >= 0),
    duplicate_lines_count INT NOT NULL DEFAULT 0 CHECK (duplicate_lines_count >= 0),
    rejected_lines_count INT NOT NULL DEFAULT 0 CHECK (rejected_lines_count >= 0),
    mbid_mapped_count INT NOT NULL DEFAULT 0 CHECK (mbid_mapped_count >= 0),
    artist_mbid_mapped_count INT NOT NULL DEFAULT 0 CHECK (artist_mbid_mapped_count >= 0),
    notes TEXT,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Bảng Lượt nghe Quan sát từ ListenBrainz (.listens NDJSON)
CREATE TABLE IF NOT EXISTS dw.lb_listens (
    listen_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id VARCHAR(64) NOT NULL REFERENCES dw.lb_dataset_manifests(dataset_id) ON DELETE CASCADE,
    pseudonymous_user_key VARCHAR(128) NOT NULL,
    listened_at TIMESTAMPTZ NOT NULL,
    listened_date DATE NOT NULL,
    recording_key TEXT NOT NULL,
    track_name TEXT NOT NULL,
    artist_key TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    release_name TEXT,
    has_recording_mbid BOOLEAN NOT NULL DEFAULT FALSE,
    has_artist_mbid BOOLEAN NOT NULL DEFAULT FALSE,
    client_source VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (dataset_id, pseudonymous_user_key, listened_at, recording_key)
);

CREATE INDEX IF NOT EXISTS idx_lb_listens_dataset_user_time
    ON dw.lb_listens (dataset_id, pseudonymous_user_key, listened_at ASC);

CREATE INDEX IF NOT EXISTS idx_lb_listens_dataset_date
    ON dw.lb_listens (dataset_id, listened_date ASC);

-- 3. Bật Row Level Security (RLS) để vượt qua kiểm định db:check
ALTER TABLE dw.lb_dataset_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE dw.lb_listens ENABLE ROW LEVEL SECURITY;

COMMIT;
