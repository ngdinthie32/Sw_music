// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnalyticsStudioView,
  type AnalyticsKpiResponse,
  type CatalogFunnelResponse,
  type LbCohortResponse,
  type RecommenderBenchmarkResponse
} from './AnalyticsStudioView';

const mockKpiPayload: AnalyticsKpiResponse = {
  data_origin: 'internal_dogfood',
  include_dogfood: true,
  summary: {
    total_observed_plays: 29,
    n_eligible_attempts: 29,
    n_cancelled_before_start: 0,
    n_pending: 0,
    n_censored: 0,
    n_start_errors: 0,
    start_error_rate_pct: 0,
    n_ttfa_valid: 29,
    ttfa_p50_ms: 120,
    ttfa_p95_ms: 450,
    n_started_finalized: 29,
    n_completed: 18,
    completion_rate_pct: 62.07,
    n_hard_skips: 5,
    early_skip_rate_pct: 17.24,
    n_playback_errors_after_start: 0
  },
  by_context: [
    {
      provider: 'audius',
      context_type: 'home_shelf',
      total_observed_plays: 15,
      n_eligible_attempts: 15,
      start_error_rate_pct: 0,
      n_ttfa_valid: 15,
      ttfa_p50_ms: 110,
      ttfa_p95_ms: 380,
      n_started_finalized: 15,
      completion_rate_pct: 66.67,
      early_skip_rate_pct: 13.33
    },
    {
      provider: 'audius',
      context_type: 'search_results',
      total_observed_plays: 14,
      n_eligible_attempts: 14,
      start_error_rate_pct: 0,
      n_ttfa_valid: 14,
      ttfa_p50_ms: 130,
      ttfa_p95_ms: 490,
      n_started_finalized: 14,
      completion_rate_pct: 57.14,
      early_skip_rate_pct: 21.43
    }
  ],
  data_quality: {
    raw_play_count: 29,
    fact_play_count: 29,
    reconciliation_gap: 0,
    duplicate_play_id_count: 0,
    duration_outlier_count: 0,
    watermark_last_received_at: '2026-11-12T00:00:00Z',
    watermark_updated_at: '2026-11-12T00:05:00Z'
  }
};

const mockCohortPayload: LbCohortResponse = {
  data_origin: 'synthetic_fixture',
  manifest: {
    dataset_id: 'lb_oct_2026_subset',
    dump_source_name: 'listenbrainz_sample.listens',
    observation_start_at: '2026-10-01T08:00:00Z',
    observation_end_at: '2026-10-28T12:00:00Z',
    total_raw_lines: 314,
    valid_listens_count: 314,
    duplicate_lines_count: 0,
    rejected_lines_count: 0,
    recording_mbid_coverage_pct: 68.15,
    artist_mbid_coverage_pct: 74.2
  },
  cohorts: [
    {
      cohort_week: '2026-09-28',
      total_cohort_users: 16,
      n_eligible_14d_users: 16,
      n_right_censored_excluded: 0,
      n_returned_w1_users: 11,
      w1_return_rate_pct: 68.75
    },
    {
      cohort_week: '2026-10-19',
      total_cohort_users: 8,
      n_eligible_14d_users: 0,
      n_right_censored_excluded: 8,
      n_returned_w1_users: 0,
      w1_return_rate_pct: null
    }
  ],
  segments: [
    {
      behavioral_segment: 'Diverse Explorer (High Freq & Broad Taste)',
      user_count: 5,
      avg_listens: 20.0,
      avg_recency_days: 3.0,
      avg_artist_diversity_pct: 60.0,
      avg_repeat_ratio_pct: 40.0,
      avg_mbid_coverage_pct: 90.0
    },
    {
      behavioral_segment: 'Repeat Loyalist (High Freq & Deep Replay)',
      user_count: 6,
      avg_listens: 20.0,
      avg_recency_days: 3.0,
      avg_artist_diversity_pct: 10.0,
      avg_repeat_ratio_pct: 85.0,
      avg_mbid_coverage_pct: 90.0
    }
  ]
};

const mockBenchmarkPayload: RecommenderBenchmarkResponse = {
  data_origin: 'synthetic_fixture',
  run_info: {
    run_id: 'c19f7559-77b2-4171-a817-cf56f790e2b7',
    dataset_id: 'lb_oct_2026_subset',
    split_timestamp: '2026-10-11T08:10:00.000Z',
    train_listens_count: 212,
    test_listens_count: 102,
    eval_users_count: 17,
    catalog_tracks_count: 18,
    half_life_days: 14.0,
    daily_cap: 5.0,
    created_at: '2026-11-12T00:00:00Z'
  },
  metrics: [
    {
      model_name: 'Personalized Taste-Profile Recommender (Time-Decay H=14d, C=5)',
      is_baseline: false,
      ndcg_at_10: 0.6471,
      catalog_coverage_pct: 100.0,
      precision_at_10: 0.153,
      recall_at_10: 0.647,
      notes: 'Cá nhân hóa theo vector sở thích decayed.'
    },
    {
      model_name: 'Popularity Baseline (Top-10 Global)',
      is_baseline: true,
      ndcg_at_10: 0.3529,
      catalog_coverage_pct: 55.56,
      precision_at_10: 0.035,
      recall_at_10: 0.353,
      notes: 'Chỉ gợi ý các bài hát phổ biến nhất.'
    }
  ]
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const emptyFunnelPayload: CatalogFunnelResponse = { funnel: null, catalog_health: null };

describe('AnalyticsStudioView', () => {
  it('renders 4 audited KPI cards with explicit denominators (N) and reconciliation stats', () => {
    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: mockKpiPayload,
          initialCohortData: mockCohortPayload,
          initialBenchmarkData: mockBenchmarkPayload,
          initialFunnelData: emptyFunnelPayload,
        })
      );
    });

    const text = host.textContent ?? '';
    // Audit V1 KPI Cards
    expect(text).toContain('Start Error Rate (Trước Start)');
    expect(text).toContain('Mẫu số N = 29 attempt đủ điều kiện');
    expect(text).toContain('Time-To-First-Audio (p50 / p95)');
    expect(text).toContain('120 ms');
    expect(text).toContain('450 ms');
    expect(text).toContain('Completion Rate (≥ 80% thời lượng)');
    expect(text).toContain('62.07%');
    expect(text).toContain('Early Skip Rate (Hard Skip)');
    expect(text).toContain('17.24%');

    // Sample Reconciliation
    expect(text).toContain('Tổng lượt phát trong fact 29');
    expect(text).toContain('Attempt đủ điều kiện 29');
    expect(text).toContain('Đã phát & Finalized 29');

    // Data Quality Badge
    expect(text).toContain('✓ 3/3 SQL DQ Passed');
    expect(text).toContain('Raw còn lưu 29 · Fact 29 · Raw chưa có fact 0');

    // Context Breakdown Rows
    expect(text).toContain('home_shelf');
    expect(text).toContain('search_results');
    expect(text).toContain('66.67%');
    expect(text).toContain('13.33%');
  });

  it('renders DQ Warning badge when reconciliation gap is non-zero', () => {
    const warnPayload: AnalyticsKpiResponse = {
      ...mockKpiPayload,
      data_quality: {
        ...mockKpiPayload.data_quality,
        reconciliation_gap: 2,
        fact_play_count: 27
      }
    };

    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: warnPayload,
          initialCohortData: mockCohortPayload,
          initialBenchmarkData: mockBenchmarkPayload,
          initialFunnelData: emptyFunnelPayload,
        })
      );
    });

    const badge = host.querySelector('[data-testid="dq-status-badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain('⚠ DQ Warning');
    expect(badge?.textContent).toContain('Raw chưa có fact 2');
  });

  it('keeps retained facts visible after their reconciled raw events expire', () => {
    act(() => {
      root.render(createElement(AnalyticsStudioView, {
        initialData: {...mockKpiPayload, data_quality: {...mockKpiPayload.data_quality, raw_play_count: 0}},
        initialCohortData: mockCohortPayload,
        initialBenchmarkData: mockBenchmarkPayload,
        initialFunnelData: emptyFunnelPayload,
      }));
    });
    const badge = host.querySelector('[data-testid="dq-status-badge"]');
    expect(badge?.textContent).toContain('✓ 3/3 SQL DQ Passed');
    expect(badge?.textContent).toContain('Raw còn lưu 0 · Fact 29');
    expect(badge?.textContent).not.toContain('Chưa có lượt phát');
  });

  it('gracefully formats null metrics as N/A without NaN or throwing errors', () => {
    const emptyPayload: AnalyticsKpiResponse = {
      data_origin: 'real_beta',
      include_dogfood: false,
      summary: {
        total_observed_plays: 0,
        n_eligible_attempts: 0,
        n_cancelled_before_start: 0,
        n_pending: 0,
        n_censored: 0,
        n_start_errors: 0,
        start_error_rate_pct: null,
        n_ttfa_valid: 0,
        ttfa_p50_ms: null,
        ttfa_p95_ms: null,
        n_started_finalized: 0,
        n_completed: 0,
        completion_rate_pct: null,
        n_hard_skips: 0,
        early_skip_rate_pct: null,
        n_playback_errors_after_start: 0
      },
      by_context: [],
      data_quality: {
        raw_play_count: 0,
        fact_play_count: 0,
        reconciliation_gap: 0,
        duplicate_play_id_count: 0,
        duration_outlier_count: 0,
        watermark_last_received_at: null,
        watermark_updated_at: null
      }
    };

    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: emptyPayload,
          initialCohortData: mockCohortPayload,
          initialBenchmarkData: mockBenchmarkPayload,
          initialFunnelData: emptyFunnelPayload,
        })
      );
    });

    const text = host.textContent ?? '';
    expect(text).not.toContain('NaN');
    expect(text).toContain('N/A');
    expect(text).toContain('Mẫu số N = 0 attempt đủ điều kiện');
  });

  it('renders ListenBrainz Manifest card, W1 Cohort retention and Behavioral Segments', () => {
    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: mockKpiPayload,
          initialCohortData: mockCohortPayload,
          initialBenchmarkData: mockBenchmarkPayload,
          initialFunnelData: emptyFunnelPayload,
        })
      );
    });

    const text = host.textContent ?? '';
    // Manifest & Bias Card
    expect(text).toContain('listenbrainz_sample.listens');
    expect(text).toContain('68.15%');
    expect(text).toContain('74.20%');

    // W1 Cohort Table
    expect(text).toContain('Bảng Giữ Chân W1 Observed-Return Cohort');
    expect(text).toContain('68.75%');
    expect(text).toContain('8 (Đã loại trừ)');

    // Behavioral Segments
    expect(text).toContain('Diverse Explorer (High Freq & Broad Taste)');
    expect(text).toContain('Repeat Loyalist (High Freq & Deep Replay)');
    expect(text).toContain('60.0%');
    expect(text).toContain('85.0%');
  });

  it('renders Recommender Benchmark table comparing Personalized model vs Popularity baseline', () => {
    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: mockKpiPayload,
          initialCohortData: mockCohortPayload,
          initialBenchmarkData: mockBenchmarkPayload,
          initialFunnelData: emptyFunnelPayload,
        })
      );
    });

    const text = host.textContent ?? '';
    expect(text).toContain('Offline Recommender Evaluation (Time-Split NDCG@10 & Coverage)');
    expect(text).toContain('Personalized Taste-Profile Recommender');
    expect(text).toContain('Popularity Baseline (Top-10 Global)');
    expect(text).toContain('0.6471');
    expect(text).toContain('100.0%');
    expect(text).toContain('0.3529');
    expect(text).toContain('55.6%');
    expect(text).toContain('15.3%');
    expect(text).toContain('64.7%');
    expect(text).toContain('17 users active ở cả 2 tập');
  });

  it('fetches KPI, Cohort, and Benchmark data on mount when initialData is not provided', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes('/api/analytics/playback-kpi')) {
        return { ok: true, json: async () => ({...mockKpiPayload, data_origin: 'real_beta'}) } as Response;
      }
      if (u.includes('/api/analytics/cohort-segments')) {
        return { ok: true, json: async () => ({data_origin: 'public_dataset', manifest: null, cohorts: [], segments: []}) } as Response;
      }
      if (u.includes('/api/analytics/recommender-benchmark')) {
        return { ok: true, json: async () => ({data_origin: 'public_dataset', run_info: null, metrics: []}) } as Response;
      }
      if (u.includes('/api/analytics/catalog-funnel')) {
        return { ok: true, json: async () => ({funnel: null, catalog_health: null}) } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });

    await act(async () => {
      root.render(createElement(AnalyticsStudioView, { apiBaseUrl: 'http://localhost:3000' }));
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/analytics/playback-kpi?data_origin=real_beta', expect.objectContaining({signal: expect.any(AbortSignal)})
    );
    expect(fetchSpy).toHaveBeenCalledWith('http://localhost:3000/api/analytics/cohort-segments?data_origin=public_dataset', expect.any(Object));
    expect(fetchSpy).toHaveBeenCalledWith('http://localhost:3000/api/analytics/recommender-benchmark?data_origin=public_dataset', expect.any(Object));
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/analytics/catalog-funnel',
      expect.objectContaining({credentials: 'same-origin', signal: expect.any(AbortSignal)}),
    );
    expect(host.textContent).toContain('Chưa có dataset cho nguồn đã chọn.');
    expect(host.textContent).toContain('Chưa có báo cáo phễu tìm kiếm và sức khỏe danh mục.');
    expect(host.textContent).toContain('SW Music — Playback Quality & Behavioral Telemetry');
    expect(host.textContent).toContain('W1 Observed-Return Cohort & Behavioral Segmentation');
    expect(host.textContent).toContain('Offline Recommender Evaluation (Time-Split NDCG@10 & Coverage)');
  });

  it('renders live Catalog Funnel metrics without hardcoded numbers and shows withheld label for small cohorts', () => {
    const customFunnelPayload: CatalogFunnelResponse = {
      funnel: {
        generated_at: '2026-12-01T10:00:00.000Z',
        total_test_cases: 40,
        baseline: {
          total_queries: 40,
          queries_with_results: 34,
          catalog_gap_count: 6,
          query_match_rate_pct: 85,
          track_selected_count: 34,
          track_selection_rate_pct: 100,
          in_app_audio_selected: 4,
          in_app_audio_started: 3,
          audio_start_success_rate_pct: 8.82,
          external_link_selected: 30,
          external_link_valid_dispatches: 27,
          external_link_dispatch_rate_pct: 90,
          true_recording_accuracy_pct: 82.35,
          embed_block_errors: 3,
          non_music_video_matches: 2,
          funnel_completion_rate_pct: 75,
        },
        optimized: {
          total_queries: 40,
          queries_with_results: 36,
          catalog_gap_count: 4,
          query_match_rate_pct: 90,
          track_selected_count: 36,
          track_selection_rate_pct: 100,
          in_app_audio_selected: 4,
          in_app_audio_started: 4,
          audio_start_success_rate_pct: 11.11,
          external_link_selected: 32,
          external_link_valid_dispatches: 32,
          external_link_dispatch_rate_pct: 100,
          true_recording_accuracy_pct: 97.22,
          embed_block_errors: 0,
          non_music_video_matches: 0,
          funnel_completion_rate_pct: 90,
        },
        delta: {
          query_match_rate_pct: 5,
          true_recording_accuracy_pct: 14.87,
          funnel_completion_rate_pct: 15,
          embed_block_errors_prevented: 3,
          non_music_videos_eliminated: 2,
        },
      },
      catalog_health: {
        checked_at: '2026-12-02T08:00:00.000Z',
        total_tracks_scanned: 205,
        unique_tracks: 204,
        in_app_streamable_count: 80,
        external_youtube_count: 124,
        healthy_tracks_count: 203,
        issues_count: 15,
        issues_by_type: {
          missing_artwork: 14,
        },
      },
    };

    const withheldCohortPayload: LbCohortResponse = {
      ...mockCohortPayload,
      data_origin: 'public_dataset',
      cohorts: [
        {
          cohort_week: '2026-10-05',
          total_cohort_users: 18,
          n_eligible_14d_users: 18,
          n_right_censored_excluded: 0,
          n_returned_w1_users: 7,
          w1_return_rate_pct: null,
          publication_status: 'withheld',
        },
      ],
    };

    act(() => {
      root.render(
        createElement(AnalyticsStudioView, {
          initialData: mockKpiPayload,
          initialCohortData: withheldCohortPayload,
          initialBenchmarkData: {...mockBenchmarkPayload, data_origin: 'public_dataset'},
          initialFunnelData: customFunnelPayload,
        }),
      );
    });

    const text = host.textContent ?? '';
    expect(text).toContain('97.22%');
    expect(text).toContain('+14.87%');
    expect(text).toContain('203 / 204');
    expect(text).toContain('80 in-app audio');
    expect(text).toContain('124 YouTube');
    expect(text).toContain('14 cảnh báo thiếu ảnh');
    expect(text).not.toContain('191 / 191');
    expect(text).not.toContain('95.45%');

    const cohortTable = host.querySelector('[data-testid="lb-cohort-table"]');
    expect(cohortTable?.textContent).toContain('Ẩn do mẫu nhỏ (< 30)');
  });
});
