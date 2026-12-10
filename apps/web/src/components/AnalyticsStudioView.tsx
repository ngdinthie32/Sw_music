// apps/web/src/components/AnalyticsStudioView.tsx
import React, {useEffect, useState} from 'react';
import {playbackDataOrigins, type PlaybackDataOrigin} from '@swmusic/contracts';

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
}

export interface LbSegmentRow {
  behavioral_segment: string;
  user_count: number;
  avg_listens: number;
  avg_recency_days: number;
  avg_artist_diversity_pct: number;
  avg_repeat_ratio_pct: number;
  avg_mbid_coverage_pct: number;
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

interface AnalyticsStudioViewProps {
  apiBaseUrl?: string;
  initialData?: AnalyticsKpiResponse;
  initialCohortData?: LbCohortResponse;
  initialBenchmarkData?: RecommenderBenchmarkResponse;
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

export const AnalyticsStudioView: React.FC<AnalyticsStudioViewProps> = ({
  apiBaseUrl = '',
  initialData,
  initialCohortData,
  initialBenchmarkData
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

  const s = data?.summary;
  const dq = data?.data_quality;
  const allDqPassed =
    dq &&
    dq.duplicate_play_id_count === 0 &&
    dq.duration_outlier_count === 0 &&
    dq.reconciliation_gap === 0;

  const fmtPct = (val: number | null | undefined) =>
    val === null || val === undefined ? 'N/A' : `${val.toFixed(2)}%`;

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

  const metrics = s ? [
    {label: 'Start Error Rate (Trước Start)', value: fmtPct(s.start_error_rate_pct), detail: 'Mẫu số N = ' + s.n_eligible_attempts + ' attempt đủ điều kiện', rate: s.start_error_rate_pct},
    {label: 'Time-To-First-Audio (p50 / p95)', value: fmtMs(s.ttfa_p50_ms) + ' / ' + fmtMs(s.ttfa_p95_ms), detail: 'N = ' + s.n_ttfa_valid + ' lượt đo được', rate: null},
    {label: 'Completion Rate (≥ 80% thời lượng)', value: fmtPct(s.completion_rate_pct), detail: s.n_completed + ' / ' + s.n_started_finalized + ' lượt', rate: s.completion_rate_pct},
    {label: 'Early Skip Rate (Hard Skip)', value: fmtPct(s.early_skip_rate_pct), detail: s.n_hard_skips + ' / ' + s.n_started_finalized + ' lượt', rate: s.early_skip_rate_pct}
  ] : [];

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
                <tr key={row.cohort_week}><td>{fmtDate(row.cohort_week)}</td><td>{row.total_cohort_users}</td><td>{row.n_eligible_14d_users}</td><td>{row.n_right_censored_excluded}{row.n_right_censored_excluded > 0 && ' (Đã loại trừ)'}</td><td>{row.n_returned_w1_users}</td><td>{fmtPct(row.w1_return_rate_pct)}</td></tr>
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
          <h2 id="funnel-heading">Search-to-Play Funnel &amp; Catalog Health Benchmark (Thực nghiệm mô phỏng)</h2>
        </div>
        <p className="studio-summary">
          Thực nghiệm mô phỏng 25 benchmark queries đa thể loại (V-Pop, Quốc tế, In-App Audio, Catalog Gaps). Toàn bộ 22 ca thành công sau tối ưu là luồng điều hướng phát YouTube được chuẩn hóa; 0 lượt audio in-app trong tập truy vấn benchmark này.
        </p>
        <div className="studio-kpis">
          <div className="studio-kpi">
            <h3>Độ chính xác bản thu (True Recording)</h3>
            <strong>95.45%</strong>
            <small>Baseline: 86.36% (+9.09% sau tối ưu · Mô phỏng 22 ca YouTube)</small>
            <progress max={100} value={95.45} aria-label="Độ chính xác bản thu" />
          </div>
          <div className="studio-kpi">
            <h3>Tỷ lệ hoàn thành phễu (Completion)</h3>
            <strong>88.0%</strong>
            <small>22/25 YouTube dispatch · 0 in-app audio · 3 gaps</small>
            <progress max={100} value={88} aria-label="Tỷ lệ hoàn thành phễu" />
          </div>
          <div className="studio-kpi">
            <h3>Lỗi chặn phát nhúng (150/101)</h3>
            <strong>0 ca</strong>
            <small>Baseline: 2 ca (-100% · Mô phỏng 22 ca YouTube)</small>
          </div>
          <div className="studio-kpi">
            <h3>Sức khỏe danh mục (Catalog Health)</h3>
            <strong>191 / 191</strong>
            <small>191 nguồn khả dụng · 72 in-app audio · 119 YouTube · 72 cảnh báo thiếu ảnh (Incompetech)</small>
            <progress max={100} value={100} aria-label="Sức khỏe danh mục" />
          </div>
        </div>

        <div className="studio-table" tabIndex={0} role="region" aria-label="Bảng so sánh phễu tìm kiếm">
          <table><caption>So sánh phễu Search-to-Play Trước và Sau Tối Ưu (Mô phỏng)</caption>
            <thead>
              <tr><th>Chỉ số phễu</th><th>Baseline (Cũ)</th><th>Optimized (Mới)</th><th>Mức chênh lệch (Delta)</th><th>Ghi chú nghiệp vụ</th></tr>
            </thead>
            <tbody>
              <tr><td>Khớp kết quả tìm kiếm</td><td>88.0% (22/25)</td><td>88.0% (22/25)</td><td>0.0%</td><td>3 truy vấn còn lại là intentional catalog gaps để kiểm tra graceful fallback</td></tr>
              <tr><td>Độ chính xác bản thu chuẩn</td><td>86.36%</td><td>95.45%</td><td>+9.09%</td><td>Khớp cả tiêu đề và nghệ sĩ, loại bỏ hoàn toàn video mashup sai lệch</td></tr>
              <tr><td>Điều hướng phát YouTube</td><td>90.91% (20/22)</td><td>100.0% (22/22)</td><td>+9.09%</td><td>Mô phỏng 22/22 truy vấn khớp link phát; không khẳng định cho toàn bộ danh mục ngoài tập mẫu</td></tr>
              <tr><td>Khởi phát audio in-app</td><td>0.0% (0/22)</td><td>0.0% (0/22)</td><td>0.0%</td><td>Tập 22 bài hát thử nghiệm phụ thuộc nguồn ngoài (chưa có tệp cục bộ)</td></tr>
              <tr><td>Lỗi chặn nhúng (Embed 150/101)</td><td>2 ca lỗi</td><td>0 ca lỗi</td><td>-100%</td><td>Trong 22 ca mô phỏng, các ID thử nghiệm đều nhúng được; ca ngoài tập mẫu tự động tìm bản thay thế hoặc chuyển bài</td></tr>
              <tr><td>Hoàn thành phễu tổng thể</td><td>80.0% (20/25)</td><td>88.0% (22/25)</td><td>+8.0%</td><td>Mô phỏng đo lường qua luồng điều hướng video chuẩn hóa</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </article>
  );
};
