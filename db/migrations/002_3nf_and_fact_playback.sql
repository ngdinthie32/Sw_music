-- db/migrations/002_3nf_and_fact_playback.sql
CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS dw;

-- 1. Bảng Bản thu âm chuẩn hóa (Canonical Recording)
CREATE TABLE IF NOT EXISTS app.recordings (
    recording_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    canonical_title TEXT NOT NULL,
    raw_title TEXT NOT NULL,
    version_type VARCHAR(50) NOT NULL DEFAULT 'original',
    duration_ms INT CHECK (duration_ms IS NULL OR duration_ms > 0),
    isrc_code VARCHAR(20),
    match_status VARCHAR(20) NOT NULL DEFAULT 'unverified'
        CHECK (match_status IN ('verified', 'candidate', 'unverified', 'conflict')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Bảng Bản phát hành (Release: Album / Single / EP / Compilation)
CREATE TABLE IF NOT EXISTS app.releases (
    release_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_title TEXT NOT NULL,
    release_type VARCHAR(20) NOT NULL DEFAULT 'single'
        CHECK (release_type IN ('album', 'single', 'ep', 'compilation', 'unknown')),
    release_date DATE,
    release_date_precision VARCHAR(10) NOT NULL DEFAULT 'day'
        CHECK (release_date_precision IN ('day', 'month', 'year', 'unknown')),
    cover_url TEXT,
    dominant_color_hex CHAR(7) NOT NULL DEFAULT '#1DB954',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Bảng Vị trí bài hát trong đĩa (Giải quyết 1 bản thu nằm ở nhiều Release)
CREATE TABLE IF NOT EXISTS app.release_tracks (
    release_track_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id UUID NOT NULL REFERENCES app.releases(release_id) ON DELETE CASCADE,
    recording_id UUID NOT NULL REFERENCES app.recordings(recording_id) ON DELETE RESTRICT,
    disc_number INT NOT NULL DEFAULT 1 CHECK (disc_number > 0),
    track_number INT NOT NULL CHECK (track_number > 0),
    UNIQUE (release_id, disc_number, track_number)
);

-- 4. Bảng Nguồn phát theo nhà cung cấp (Audius, Jamendo, YouTube, Local)
CREATE TABLE IF NOT EXISTS app.track_sources (
    source_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recording_id UUID REFERENCES app.recordings(recording_id) ON DELETE SET NULL,
    provider VARCHAR(30) NOT NULL,
    provider_track_id VARCHAR(128) NOT NULL,
    capability VARCHAR(20) NOT NULL DEFAULT 'full_audio'
        CHECK (capability IN ('full_audio', 'preview', 'embed', 'local')),
    stream_url TEXT,
    source_page_url TEXT,
    license_url TEXT,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    last_observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_track_id)
);

-- 5. Bảng Quản lý Watermark cho ETL Incremental
CREATE TABLE IF NOT EXISTS dw.etl_watermarks (
    job_name VARCHAR(64) PRIMARY KEY,
    last_received_at TIMESTAMPTZ NOT NULL DEFAULT '1970-01-01T00:00:00Z',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO dw.etl_watermarks (job_name, last_received_at)
VALUES ('reduce_fact_playback', '1970-01-01T00:00:00Z')
ON CONFLICT (job_name) DO NOTHING;

-- 6. Bảng Fact Trung tâm: 1 dòng / play_id đã reduce
CREATE TABLE IF NOT EXISTS dw.fact_playback (
    play_id UUID PRIMARY KEY,
    pseudonymous_user_key VARCHAR(128) NOT NULL DEFAULT 'unknown',
    recording_id UUID REFERENCES app.recordings(recording_id),
    release_id UUID REFERENCES app.releases(release_id),
    source_id UUID REFERENCES app.track_sources(source_id),
    provider VARCHAR(30) NOT NULL,
    provider_track_id VARCHAR(128) NOT NULL,
    context_type VARCHAR(30) NOT NULL DEFAULT 'unknown',
    context_id VARCHAR(120),
    is_internal_dogfood BOOLEAN NOT NULL DEFAULT FALSE,

    -- Mốc thời gian & độ trễ âm thanh (TTFA)
    requested_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    last_event_received_at TIMESTAMPTZ NOT NULL,
    ttfa_ms INT CHECK (ttfa_ms IS NULL OR ttfa_ms >= 0),

    -- Số đo thời lượng thực phát & kết cục lượt nghe
    listened_ms INT NOT NULL DEFAULT 0 CHECK (listened_ms >= 0),
    track_duration_ms INT CHECK (track_duration_ms IS NULL OR track_duration_ms > 0),
    end_reason VARCHAR(30),
    error_code VARCHAR(64),
    outcome_status VARCHAR(30) NOT NULL
        CHECK (outcome_status IN (
            'completed',
            'early_skip',
            'partial_play',
            'start_error',
            'playback_error',
            'cancelled_before_start',
            'pending',
            'censored'
        )),

    -- Các cờ chuẩn hóa phục vụ tính Tử số / Mẫu số trên Dashboard DA
    is_eligible_attempt BOOLEAN NOT NULL DEFAULT TRUE,
    is_started BOOLEAN NOT NULL DEFAULT FALSE,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    is_hard_skip BOOLEAN NOT NULL DEFAULT FALSE,
    is_finalized BOOLEAN NOT NULL DEFAULT FALSE,

    formula_version VARCHAR(16) NOT NULL DEFAULT 'v1.0',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index phục vụ truy vấn Dashboard DA & Reconciliation
CREATE INDEX IF NOT EXISTS idx_fact_playback_requested_at
    ON dw.fact_playback (requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_fact_playback_kpi_filter
    ON dw.fact_playback (provider, context_type, outcome_status)
    WHERE is_internal_dogfood = FALSE;

CREATE INDEX IF NOT EXISTS idx_fact_playback_watermark
    ON dw.fact_playback (last_event_received_at);

-- Row Level Security (RLS) enforcement
ALTER TABLE app.recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.release_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.track_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE dw.fact_playback ENABLE ROW LEVEL SECURITY;
ALTER TABLE dw.etl_watermarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA dw FROM public;
