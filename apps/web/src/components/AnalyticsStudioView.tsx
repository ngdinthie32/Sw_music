// apps/web/src/components/AnalyticsStudioView.tsx
import React, {useEffect, useState} from 'react';
import {playbackDataOrigins, type PlaybackDataOrigin} from '@swmusic/contracts';
import './analyticsStudio.css';

type DatasetOrigin = Extract<PlaybackDataOrigin, 'public_dataset' | 'synthetic' | 'synthetic_fixture' | 'unknown'>;
const originLabels: Record<PlaybackDataOrigin, string> = {
  real_beta: 'Beta thật', internal_dogfood: 'Thử nghiệm nội bộ', public_dataset: 'Dữ liệu công khai',
  synthetic: 'Tổng hợp', synthetic_fixture: 'Tổng hợp · fixture', unknown: 'Chưa xác minh'
};
const datasetOrigins = ['public_dataset', 'synthetic', 'synthetic_fixture', 'unknown'] as const;

export interface PlaybackKpiSummary {
  total_observed_plays: number;
  n_eligible_attempts: number;
  n_cancelled_before_start: number;
  n_pending: number;
  n_censored: number;
  n_start_errors: number;
  start_error_rate_pct: number | null;
  n_ttfa_valid: number;
  ttfa_p50_ms: number | null;
  ttfa_p95_ms: number | null;
  n_started_finalized: number;
  n_completed: number;
  completion_rate_pct: number | null;
  n_hard_skips: number;
  early_skip_rate_pct: number | null;
  n_playback_errors_after_start: number;
}

export interface ContextKpiRow {
  provider: string;
  context_type: string;
  total_observed_plays: number;
  n_eligible_attempts: number;
  start_error_rate_pct: number | null;
  n_ttfa_valid: number;
  ttfa_p50_ms: number | null;
  ttfa_p95_ms: number | null;
  n_started_finalized: number;
  completion_rate_pct: number | null;
  early_skip_rate_pct: number | null;
}

export interface DataQualityReport {
  raw_play_count: number;
  fact_play_count: number;
  reconciliation_gap: number;
  duplicate_play_id_count: number;
  duration_outlier_count: number;
  watermark_last_received_at: string | null;
  watermark_updated_at: string | null;
}

export interface AnalyticsKpiResponse {
  data_origin: PlaybackDataOrigin;
  include_dogfood: boolean;
  summary: PlaybackKpiSummary;
  by_context: ContextKpiRow[];
  data_quality: DataQualityReport;
}

export interface LbDatasetManifest {
  dataset_id: string;
  dump_source_name: string;
  observation_start_at: string;
  observation_end_at: string;
  total_raw_lines: number;
  valid_listens_count: number;
  duplicate_lines_count: number;
  rejected_lines_count: number;
  recording_mbid_coverage_pct: number | null;
  artist_mbid_coverage_pct: number | null;
}

export interface LbCohortRow {
  cohort_week: string;
  total_cohort_users: number;
  n_eligible_14d_users: number;
  n_right_censored_excluded: number;
  n_returned_w1_users: number;
  w1_return_rate_pct: number | null;
  publication_status?: 'measured' | 'withheld';
}

export interface LbSegmentRow {
  behavioral_segment: string;
  user_count: number;
  avg_listens: number;
  avg_recency_days: number;
  avg_artist_diversity_pct: number;
  avg_repeat_ratio_pct: number;
  avg_mbid_coverage_pct: number;
  publication_status?: 'measured' | 'withheld';
}

export interface LbCohortResponse {
  data_origin: DatasetOrigin;
  manifest: LbDatasetManifest | null;
  cohorts: LbCohortRow[];
  segments: LbSegmentRow[];
}

export interface RecommenderRunInfo {
  run_id: string;
  dataset_id: string;
  split_timestamp: string;
  train_listens_count: number;
  test_listens_count: number;
  eval_users_count: number;
  catalog_tracks_count: number;
  half_life_days: number;
  daily_cap: number;
  created_at: string;
}

export interface RecommenderMetricRow {
  model_name: string;
  is_baseline: boolean;
  ndcg_at_10: number;
  catalog_coverage_pct: number;
  precision_at_10: number;
  recall_at_10: number;
  notes: string;
}

export interface RecommenderBenchmarkResponse {
  data_origin: DatasetOrigin;
  run_info: RecommenderRunInfo | null;
  metrics: RecommenderMetricRow[];
}

export interface SearchFunnelStageMetrics {
  total_queries: number;
  queries_with_results: number;
  catalog_gap_count: number;
  query_match_rate_pct: number;
  track_selected_count: number;
  track_selection_rate_pct: number;
  in_app_audio_selected: number;
  in_app_audio_started: number;
  audio_start_success_rate_pct: number;
  external_link_selected: number;
  external_link_valid_dispatches: number;
  external_link_dispatch_rate_pct: number;
  true_recording_accuracy_pct: number;
  embed_block_errors: number;
  non_music_video_matches: number;
  funnel_completion_rate_pct: number;
}

export interface SearchFunnelReport {
  generated_at: string;
  total_test_cases: number;
  baseline: SearchFunnelStageMetrics;
  optimized: SearchFunnelStageMetrics;
  delta: {
    query_match_rate_pct: number;
    true_recording_accuracy_pct: number;
    funnel_completion_rate_pct: number;
    embed_block_errors_prevented: number;
    non_music_videos_eliminated: number;
  };
}

export interface CatalogHealthSummary {
  checked_at: string;
  total_tracks_scanned: number;
  unique_tracks: number;
  in_app_streamable_count: number;
  external_youtube_count: number;
  healthy_tracks_count: number;
  issues_count: number;
  issues_by_type?: {
    embed_blocked_topic_channel?: number;
    legacy_id_redirected?: number;
    invalid_id_format?: number;
    missing_artwork?: number;
    duplicate_id?: number;
    duplicate_title_artist?: number;
  };
}

export interface CatalogFunnelResponse {
  funnel: SearchFunnelReport | null;
  catalog_health: CatalogHealthSummary | null;
}

interface AnalyticsStudioViewProps {
  apiBaseUrl?: string;
  initialData?: AnalyticsKpiResponse;
  initialCohortData?: LbCohortResponse;
  initialBenchmarkData?: RecommenderBenchmarkResponse;
  initialFunnelData?: CatalogFunnelResponse;
}

function useOriginReport<T extends {data_origin: PlaybackDataOrigin}>(
  url: string, origin: PlaybackDataOrigin, refresh: number, initial: T | undefined
): {data?: T; error?: string; loading: boolean} {
  const [result, setResult] = useState<{url: string; refresh: number; data?: T; error?: string}>();
  useEffect(() => {
    if (refresh === 0 && initial?.data_origin === origin) return;
    const controller = new AbortController();
    void fetch(url, {signal: controller.signal, credentials: 'same-origin'}).then(async (response) => {
      if (!response.ok) throw new Error(`Không tải được dữ liệu (HTTP ${response.status}).`);
      const data = await response.json() as T;
      if (data.data_origin !== origin) throw new Error('Nguồn dữ liệu trả về không khớp bộ lọc.');
      if (!controller.signal.aborted) setResult({url, refresh, data});
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({url, refresh, error: error instanceof Error ? error.message : 'Không tải được dữ liệu.'});
    });
    return () => controller.abort();
  }, [url, origin, refresh, initial]);

  if (refresh === 0 && initial?.data_origin === origin) return {data: initial, loading: false};
  if (result?.url === url && result.refresh === refresh) return {...result, loading: false};
  return {loading: true};
}

function useCatalogFunnelReport(
  url: string,
  refresh: number,
  initial: CatalogFunnelResponse | undefined,
): {data?: CatalogFunnelResponse; error?: string; loading: boolean} {
  const [result, setResult] = useState<{url: string; refresh: number; data?: CatalogFunnelResponse; error?: string}>();
  useEffect(() => {
    if (refresh === 0 && initial !== undefined) return;
    const controller = new AbortController();
    void fetch(url, {signal: controller.signal, credentials: 'same-origin'}).then(async (response) => {
      if (!response.ok) throw new Error(`Không tải được báo cáo danh mục (HTTP ${response.status}).`);
      const payload = await response.json() as CatalogFunnelResponse;
      if (!controller.signal.aborted) {
        setResult({
          url,
          refresh,
          data: {
            funnel: payload?.funnel ?? null,
            catalog_health: payload?.catalog_health ?? null,
          },
        });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setResult({
          url,
          refresh,
          error: error instanceof Error ? error.message : 'Không tải được báo cáo danh mục.',
        });
      }
    });
    return () => controller.abort();
  }, [url, refresh, initial]);

  if (refresh === 0 && initial !== undefined) return {data: initial, loading: false};
  if (result?.url === url && result.refresh === refresh) return {...result, loading: false};
  return {loading: true};
}

export const AnalyticsStudioView: React.FC<AnalyticsStudioViewProps> = ({
  apiBaseUrl = '',
  initialData,
  initialCohortData,
  initialBenchmarkData,
  initialFunnelData,
}) => {
  const [playbackOrigin, setPlaybackOrigin] = useState<PlaybackDataOrigin>(initialData?.data_origin ?? 'real_beta');
  const [datasetOrigin, setDatasetOrigin] = useState<DatasetOrigin>(initialCohortData?.data_origin ?? initialBenchmarkData?.data_origin ?? 'public_dataset');
  const [refresh, setRefresh] = useState(0);
  const {data, loading, error} = useOriginReport(
    `${apiBaseUrl}/api/analytics/playback-kpi?data_origin=${playbackOrigin}`, playbackOrigin, refresh, initialData
  );
  const {data: cohortData, loading: cohortLoading, error: cohortError} = useOriginReport(
    `${apiBaseUrl}/api/analytics/cohort-segments?data_origin=${datasetOrigin}`, datasetOrigin, refresh, initialCohortData
  );
  const {data: benchmarkData, loading: benchmarkLoading, error: benchmarkError} = useOriginReport(
    `${apiBaseUrl}/api/analytics/recommender-benchmark?data_origin=${datasetOrigin}`, datasetOrigin, refresh, initialBenchmarkData
  );
  const {data: funnelPayload, loading: funnelLoading, error: funnelError} = useCatalogFunnelReport(
    `${apiBaseUrl}/api/analytics/catalog-funnel`, refresh, initialFunnelData
  );

  const s = data?.summary;
  const dq = data?.data_quality;
  const allDqPassed =
    dq &&
    dq.duplicate_play_id_count === 0 &&
    dq.duration_outlier_count === 0 &&
    dq.reconciliation_gap === 0;

  const fmtPct = (val: number | null | undefined) =>
    val === null || val === undefined ? 'N/A' : `${val.toFixed(2)}%`;

  const fmtSignedPct = (val: number | null | undefined) => {
    if (val === null || val === undefined) return 'N/A';
    const prefix = val > 0 ? '+' : '';
    return `${prefix}${val.toFixed(2)}%`;
  };

  const fmtMs = (val: number | null | undefined) =>
    val === null || val === undefined ? 'N/A' : `${Math.round(val)} ms`;

  const fmtDate = (d: string | null | undefined) => {
    if (!d) return 'N/A';
    try {
      return new Date(d).toISOString().slice(0, 10);
    } catch {
      return d.slice(0, 10);
    }
  };

  const mf = cohortData?.manifest;
  const runInfo = benchmarkData?.run_info;
  const funnel = funnelPayload?.funnel ?? null;
  const catalogHealth = funnelPayload?.catalog_health ?? null;

  const metrics = s ? [
    {label: 'Start Error Rate (Trước Start)', value: fmtPct(s.start_error_rate_pct), detail: 'Mẫu số N = ' + s.n_eligible_attempts + ' attempt đủ điều kiện', rate: s.start_error_rate_pct},
    {label: 'Time-To-First-Audio (p50 / p95)', value: fmtMs(s.ttfa_p50_ms) + ' / ' + fmtMs(s.ttfa_p95_ms), detail: 'N = ' + s.n_ttfa_valid + ' lượt đo được', rate: null},
    {label: 'Completion Rate (≥ 80% thời lượng)', value: fmtPct(s.completion_rate_pct), detail: s.n_completed + ' / ' + s.n_started_finalized + ' lượt', rate: s.completion_rate_pct},
    {label: 'Early Skip Rate (Hard Skip)', value: fmtPct(s.early_skip_rate_pct), detail: s.n_hard_skips + ' / ' + s.n_started_finalized + ' lượt', rate: s.early_skip_rate_pct}
  ] : [];

  const catalogHealthyPct =
    catalogHealth && catalogHealth.unique_tracks > 0
      ? Math.min(100, Math.round((10000 * catalogHealth.healthy_tracks_count) / catalogHealth.unique_tracks) / 100)
      : null;

  const dispatchDeltaPct =
    funnel
      ? funnel.optimized.external_link_dispatch_rate_pct - funnel.baseline.external_link_dispatch_rate_pct
      : null;

  const inAppDeltaPct =
    funnel
      ? funnel.optimized.audio_start_success_rate_pct - funnel.baseline.audio_start_success_rate_pct
      : null;

  return (
    <article className="studio-page" aria-label="Analytics Studio Dashboard">
      <header className="studio-hero">
        <div><p>Analytics Studio</p><h1>SW Music — Playback Quality &amp; Behavioral Telemetry</h1></div>
        <div className="studio-actions">
          <label>Nguồn lượt phát <select value={playbackOrigin} onChange={(event) => setPlaybackOrigin(event.currentTarget.value as PlaybackDataOrigin)}>
            {playbackDataOrigins.map((origin) => <option key={origin} value={origin}>{originLabels[origin]}</option>)}
          </select></label>
          <label>Nguồn cohort và benchmark <select value={datasetOrigin} onChange={(event) => setDatasetOrigin(event.currentTarget.value as DatasetOrigin)}>
            {datasetOrigins.map((origin) => <option key={origin} value={origin}>{originLabels[origin]}</option>)}
          </select></label>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}>Làm mới</button>
        </div>
        <p className="studio-summary">{originLabels[playbackOrigin]} <code>{playbackOrigin}</code>{s && ` · N = ${s.total_observed_plays} lượt phát`}</p>
      </header>

      <section className="studio-section" aria-labelledby="quality-heading">
        <div className="studio-section-heading">
          <h2 id="quality-heading">Chất lượng phát nhạc</h2>
          {dq && (
            <p data-testid="dq-status-badge" className="studio-dq" data-passed={Boolean(allDqPassed)}>
              {allDqPassed && dq.raw_play_count === 0 && dq.fact_play_count === 0 ? 'Chưa có lượt phát để đối soát' : allDqPassed ? '✓ 3/3 SQL DQ Passed' : '⚠ DQ Warning'}
              {' · Raw còn lưu '}{dq.raw_play_count}{' · Fact '}{dq.fact_play_count}{' · Raw chưa có fact '}{dq.reconciliation_gap}
            </p>
          )}
        </div>
        {loading && <p role="status">Đang tải dữ liệu phát nhạc…</p>}
        {error && <p role="alert" className="studio-error">{error}</p>}
        {s && (
          <>
            <div className="studio-kpis">
              {metrics.map((metric) => (
                <div key={metric.label} className="studio-kpi">
                  <h3>{metric.label}</h3><strong>{metric.value}</strong><small>{metric.detail}</small>
                  {metric.rate !== null && <progress max={100} value={metric.rate} aria-label={metric.label} />}
                </div>
              ))}
            </div>
            <p className="studio-summary">Tổng lượt phát trong fact {s.total_observed_plays} · Attempt đủ điều kiện {s.n_eligible_attempts} · Đã phát &amp; Finalized {s.n_started_finalized} · Hủy trước start {s.n_cancelled_before_start} · Pending {s.n_pending} · Censored {s.n_censored}</p>
          </>
        )}
        {!!data?.by_context.length && (
          <div className="studio-table" tabIndex={0} role="region" aria-label="Chất lượng phát theo ngữ cảnh">
            <table><caption>Chất lượng phát theo ngữ cảnh</caption>
              <thead><tr><th>Nguồn</th><th>Ngữ cảnh</th><th>Lượt</th><th>Lỗi start</th><th>TTFA p50 / p95</th><th>Hoàn thành</th><th>Bỏ sớm</th></tr></thead>
              <tbody>{data.by_context.map((row) => (
                <tr key={row.provider + '/' + row.context_type}><td>{row.provider}</td><td>{row.context_type}</td><td>{row.total_observed_plays}</td><td>{fmtPct(row.start_error_rate_pct)}</td><td>{fmtMs(row.ttfa_p50_ms)} / {fmtMs(row.ttfa_p95_ms)}</td><td>{fmtPct(row.completion_rate_pct)}</td><td>{fmtPct(row.early_skip_rate_pct)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-section" aria-labelledby="cohort-heading">
        <div className="studio-section-heading"><h2 id="cohort-heading">W1 Observed-Return Cohort &amp; Behavioral Segmentation</h2></div>
        <p className="studio-summary">{originLabels[datasetOrigin]} <code>{datasetOrigin}</code>{cohortData && ` · N = ${mf?.valid_listens_count ?? 0} lượt nghe`}</p>
        {cohortLoading && <p role="status">Đang tải dữ liệu cohort…</p>}
        {cohortError && <p role="alert" className="studio-error">{cohortError}</p>}
        {mf && (
          <div className="studio-meta" data-testid="lb-manifest-card">
            <div><small>Nguồn snapshot</small><strong>{mf.dump_source_name}</strong></div>
            <div><small>Cửa sổ quan sát</small><strong>{fmtDate(mf.observation_start_at)} → {fmtDate(mf.observation_end_at)}</strong></div>
            <div><small>Bản thu / nghệ sĩ có MBID</small><strong>{fmtPct(mf.recording_mbid_coverage_pct)} / {fmtPct(mf.artist_mbid_coverage_pct)}</strong></div>
          </div>
        )}
        {cohortData && !mf && <p>Chưa có dataset cho nguồn đã chọn.</p>}
        {!!cohortData?.cohorts.length && (
          <div className="studio-table" data-testid="lb-cohort-table" tabIndex={0} role="region" aria-label="Tỷ lệ quay lại theo cohort">
            <table><caption>Bảng Giữ Chân W1 Observed-Return Cohort</caption>
              <thead><tr><th>Tuần gia nhập</th><th>Người nghe</th><th>Đủ 14 ngày</th><th>Thiếu 14 ngày</th><th>Quay lại W1</th><th>Tỷ lệ W1</th></tr></thead>
              <tbody>{cohortData.cohorts.map((row) => (
                <tr key={row.cohort_week}>
                  <td>{fmtDate(row.cohort_week)}</td>
                  <td>{row.total_cohort_users}</td>
                  <td>{row.n_eligible_14d_users}</td>
                  <td>{row.n_right_censored_excluded}{row.n_right_censored_excluded > 0 && ' (Đã loại trừ)'}</td>
                  <td>{row.n_returned_w1_users}</td>
                  <td>{row.publication_status === 'withheld' && row.w1_return_rate_pct === null ? 'Ẩn do mẫu nhỏ (< 30)' : fmtPct(row.w1_return_rate_pct)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {!!cohortData?.segments.length && (
          <div className="studio-table" data-testid="lb-segments-table" tabIndex={0} role="region" aria-label="Phân khúc người nghe">
            <table><caption>Phân khúc người nghe</caption>
              <thead><tr><th>Nhóm</th><th>Người nghe</th><th>Lượt nghe TB</th><th>Recency TB</th><th>Đa dạng nghệ sĩ</th><th>Nghe lặp lại</th><th>MBID TB</th></tr></thead>
              <tbody>{cohortData.segments.map((row) => (
                <tr key={row.behavioral_segment}><td>{row.behavioral_segment}</td><td>{row.user_count}</td><td>{row.avg_listens}</td><td>{row.avg_recency_days} ngày</td><td>{row.avg_artist_diversity_pct.toFixed(1)}%</td><td>{row.avg_repeat_ratio_pct.toFixed(1)}%</td><td>{row.avg_mbid_coverage_pct.toFixed(1)}%</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-section" data-testid="recommender-benchmark-section" aria-labelledby="recommender-heading">
        <div className="studio-section-heading"><h2 id="recommender-heading">Offline Recommender Evaluation (Time-Split NDCG@10 &amp; Coverage)</h2></div>
        <p className="studio-summary">{originLabels[datasetOrigin]} <code>{datasetOrigin}</code>{benchmarkData && ` · N = ${runInfo?.eval_users_count ?? 0} người nghe`}</p>
        {benchmarkLoading && <p role="status">Đang tải kết quả benchmark…</p>}
        {benchmarkError && <p role="alert" className="studio-error">{benchmarkError}</p>}
        {runInfo && (
          <div className="studio-meta" data-testid="recommender-metadata-card">
            <div><small>Mốc phân tách</small><strong>{fmtDate(runInfo.split_timestamp)}</strong></div>
            <div><small>Train / Test</small><strong>{runInfo.train_listens_count} / {runInfo.test_listens_count} lượt nghe</strong></div>
            <div><small>{runInfo.catalog_tracks_count} bài trong danh mục</small><strong>{runInfo.eval_users_count} users active ở cả 2 tập</strong></div>
          </div>
        )}
        {benchmarkData && !runInfo && <p>Chưa có lần đánh giá cho nguồn đã chọn.</p>}
        {!!benchmarkData?.metrics.length && (
          <div className="studio-table" data-testid="recommender-metrics-table" tabIndex={0} role="region" aria-label="So sánh thuật toán gợi ý">
            <table><caption>So sánh thuật toán gợi ý</caption>
              <thead><tr><th>Mô hình</th><th>NDCG@10</th><th>Coverage</th><th>Precision@10</th><th>Recall@10</th></tr></thead>
              <tbody>{benchmarkData.metrics.map((row) => (
                <tr key={row.model_name}><td>{row.model_name}</td><td>{row.ndcg_at_10.toFixed(4)}</td><td>{row.catalog_coverage_pct.toFixed(1)}%</td><td>{(100 * row.precision_at_10).toFixed(1)}%</td><td>{(100 * row.recall_at_10).toFixed(1)}%</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-section" data-testid="search-funnel-section" aria-labelledby="funnel-heading">
        <div className="studio-section-heading">
          <h2 id="funnel-heading">Search-to-Play Funnel &amp; Catalog Health Benchmark</h2>
        </div>
        {funnelLoading && <p role="status">Đang tải báo cáo phễu và sức khỏe danh mục…</p>}
        {funnelError && <p role="alert" className="studio-error">{funnelError}</p>}
        {!funnelLoading && !funnelError && !funnel && !catalogHealth && (
          <p>Chưa có báo cáo phễu tìm kiếm và sức khỏe danh mục.</p>
        )}
        {(funnel || catalogHealth) && (
          <>
            <p className="studio-summary">
              {funnel && (
                <>
                  Benchmark {funnel.total_test_cases} truy vấn kiểm định (Cập nhật {fmtDate(funnel.generated_at)}
                  {' · '}{funnel.optimized.external_link_valid_dispatches}/{funnel.optimized.total_queries} ca điều hướng hợp lệ
                  {' · '}{funnel.optimized.in_app_audio_started} lượt audio in-app
                  {' · '}{funnel.optimized.catalog_gap_count} catalog gaps).
                </>
              )}
              {funnel && catalogHealth && ' '}
              {catalogHealth && (
                <>
                  Kiểm định danh mục ngày {fmtDate(catalogHealth.checked_at)}: {catalogHealth.healthy_tracks_count}/{catalogHealth.unique_tracks} bài khả dụng.
                </>
              )}
            </p>

            <div className="studio-kpis">
              {funnel && (
                <>
                  <div className="studio-kpi">
                    <h3>Độ chính xác bản thu (True Recording)</h3>
                    <strong>{fmtPct(funnel.optimized.true_recording_accuracy_pct)}</strong>
                    <small>
                      Baseline: {fmtPct(funnel.baseline.true_recording_accuracy_pct)} ({fmtSignedPct(funnel.delta.true_recording_accuracy_pct)} · N = {funnel.optimized.queries_with_results} ca khớp)
                    </small>
                    <progress max={100} value={funnel.optimized.true_recording_accuracy_pct} aria-label="Độ chính xác bản thu" />
                  </div>
                  <div className="studio-kpi">
                    <h3>Tỷ lệ hoàn thành phễu (Completion)</h3>
                    <strong>{fmtPct(funnel.optimized.funnel_completion_rate_pct)}</strong>
                    <small>
                      {funnel.optimized.external_link_valid_dispatches}/{funnel.optimized.total_queries} YouTube dispatch · {funnel.optimized.in_app_audio_started} in-app audio · {funnel.optimized.catalog_gap_count} gaps
                    </small>
                    <progress max={100} value={funnel.optimized.funnel_completion_rate_pct} aria-label="Tỷ lệ hoàn thành phễu" />
                  </div>
                  <div className="studio-kpi">
                    <h3>Lỗi chặn phát nhúng (150/101)</h3>
                    <strong>{funnel.optimized.embed_block_errors} ca</strong>
                    <small>
                      Baseline: {funnel.baseline.embed_block_errors} ca (Giảm {funnel.delta.embed_block_errors_prevented} ca chặn nhúng)
                    </small>
                  </div>
                </>
              )}
              {catalogHealth && (
                <div className="studio-kpi">
                  <h3>Sức khỏe danh mục (Catalog Health)</h3>
                  <strong>{catalogHealth.healthy_tracks_count} / {catalogHealth.unique_tracks}</strong>
                  <small>
                    {catalogHealth.in_app_streamable_count} in-app audio · {catalogHealth.external_youtube_count} YouTube · {catalogHealth.issues_by_type?.missing_artwork ?? 0} cảnh báo thiếu ảnh
                  </small>
                  {catalogHealthyPct !== null && (
                    <progress max={100} value={catalogHealthyPct} aria-label="Sức khỏe danh mục" />
                  )}
                </div>
              )}
            </div>

            {funnel && (
              <div className="studio-table" tabIndex={0} role="region" aria-label="Bảng so sánh phễu tìm kiếm">
                <table><caption>So sánh phễu Search-to-Play Trước và Sau Tối Ưu</caption>
                  <thead>
                    <tr><th>Chỉ số phễu</th><th>Baseline (Cũ)</th><th>Optimized (Mới)</th><th>Mức chênh lệch (Delta)</th><th>Chi tiết mẫu</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Khớp kết quả tìm kiếm</td>
                      <td>{fmtPct(funnel.baseline.query_match_rate_pct)} ({funnel.baseline.queries_with_results}/{funnel.baseline.total_queries})</td>
                      <td>{fmtPct(funnel.optimized.query_match_rate_pct)} ({funnel.optimized.queries_with_results}/{funnel.optimized.total_queries})</td>
                      <td>{fmtSignedPct(funnel.delta.query_match_rate_pct)}</td>
                      <td>{funnel.optimized.catalog_gap_count} catalog gaps để kiểm tra graceful fallback</td>
                    </tr>
                    <tr>
                      <td>Độ chính xác bản thu chuẩn</td>
                      <td>{fmtPct(funnel.baseline.true_recording_accuracy_pct)}</td>
                      <td>{fmtPct(funnel.optimized.true_recording_accuracy_pct)}</td>
                      <td>{fmtSignedPct(funnel.delta.true_recording_accuracy_pct)}</td>
                      <td>Đã loại bỏ {funnel.delta.non_music_videos_eliminated} kết quả phi âm nhạc</td>
                    </tr>
                    <tr>
                      <td>Điều hướng phát YouTube</td>
                      <td>{fmtPct(funnel.baseline.external_link_dispatch_rate_pct)} ({funnel.baseline.external_link_valid_dispatches}/{funnel.baseline.external_link_selected})</td>
                      <td>{fmtPct(funnel.optimized.external_link_dispatch_rate_pct)} ({funnel.optimized.external_link_valid_dispatches}/{funnel.optimized.external_link_selected})</td>
                      <td>{fmtSignedPct(dispatchDeltaPct)}</td>
                      <td>Trên tập {funnel.optimized.external_link_selected} liên kết YouTube được chọn</td>
                    </tr>
                    <tr>
                      <td>Khởi phát audio in-app</td>
                      <td>{fmtPct(funnel.baseline.audio_start_success_rate_pct)} ({funnel.baseline.in_app_audio_started}/{funnel.baseline.queries_with_results})</td>
                      <td>{fmtPct(funnel.optimized.audio_start_success_rate_pct)} ({funnel.optimized.in_app_audio_started}/{funnel.optimized.queries_with_results})</td>
                      <td>{fmtSignedPct(inAppDeltaPct)}</td>
                      <td>{funnel.optimized.in_app_audio_selected} ca chọn luồng in-app audio</td>
                    </tr>
                    <tr>
                      <td>Lỗi chặn nhúng (Embed 150/101)</td>
                      <td>{funnel.baseline.embed_block_errors} ca lỗi</td>
                      <td>{funnel.optimized.embed_block_errors} ca lỗi</td>
                      <td>{funnel.optimized.embed_block_errors - funnel.baseline.embed_block_errors} ca</td>
                      <td>Ngăn chặn {funnel.delta.embed_block_errors_prevented} ca lỗi nhúng</td>
                    </tr>
                    <tr>
                      <td>Hoàn thành phễu tổng thể</td>
                      <td>{fmtPct(funnel.baseline.funnel_completion_rate_pct)} ({funnel.baseline.external_link_valid_dispatches + funnel.baseline.in_app_audio_started}/{funnel.baseline.total_queries})</td>
                      <td>{fmtPct(funnel.optimized.funnel_completion_rate_pct)} ({funnel.optimized.external_link_valid_dispatches + funnel.optimized.in_app_audio_started}/{funnel.optimized.total_queries})</td>
                      <td>{fmtSignedPct(funnel.delta.funnel_completion_rate_pct)}</td>
                      <td>Tổng N = {funnel.total_test_cases} truy vấn kiểm định</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </article>
  );
};
