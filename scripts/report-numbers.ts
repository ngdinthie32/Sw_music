import {createHash} from 'node:crypto';

export const numbersPath = 'reports/numbers.json';
export const reportPath = 'docs/EXECUTIVE_INSIGHTS_REPORT.md';
export const notebookPath = 'notebooks/sw_music_analytics.ipynb';

export const queries = {
  'lb_inventory_v1': `SELECT m.dataset_id, m.total_raw_lines, m.duplicate_lines_count,
    m.observation_start_at::text AS window_start, m.observation_end_at::text AS window_end,
    count(l.listen_id)::int AS valid_listens, count(DISTINCT l.pseudonymous_user_key)::int AS distinct_accounts
    FROM dw.lb_dataset_manifests m LEFT JOIN dw.lb_listens l
      ON l.dataset_id = m.dataset_id AND l.data_origin = m.data_origin
    WHERE m.dataset_id = $1 AND m.data_origin = $2
      AND ($2 <> 'public_dataset' OR m.public_sample->>'portfolio_sample_ready' = 'true')
    GROUP BY m.dataset_id`,
  'lb_w1_v1': `SELECT to_char(cohort_week, 'YYYY-MM-DD') AS cohort_week,
    total_cohort_users, n_eligible_14d_users, n_returned_w1_users, n_right_censored_excluded,
    w1_return_rate_pct
    FROM dw.v_lb_w1_cohort_retention
    WHERE dataset_id = $1 AND data_origin = $2
    ORDER BY cohort_week`,
  'lb_public_segments_v1': `SELECT behavioral_segment, count(*)::int AS accounts
    FROM dw.v_lb_user_behavioral_segments
    WHERE dataset_id = $1 AND data_origin = 'public_dataset'
    GROUP BY behavioral_segment ORDER BY behavioral_segment`,
  'synthetic_manifest_v1': `SELECT run_id::text, output_sha256 FROM dw.synthetic_run_manifests
    WHERE dataset_id = $1 AND is_active AND generator_version = 'synthetic-v2'`,
  'synthetic_effect_validation_v1': 'scripts/validate-synthetic.ts, source artifact checksum and active SQL manifest must match; user-clustered effect CIs and independent Bernoulli power simulations are separate checks.',
  'playback_synthetic_inventory_v1': `SELECT count(*)::int AS fact_count
    FROM dw.fact_playback f JOIN dw.synthetic_run_manifests m
      ON f.context_id LIKE 'synthetic:' || m.run_id::text || ':%'
    WHERE f.data_origin = 'synthetic' AND m.is_active AND m.dataset_id = $1`,
  'playback_synthetic_ttfa_v1': `SELECT count(*)::int AS eligible_count,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ttfa_ms))::int AS p50_ms,
    round(percentile_cont(0.95) WITHIN GROUP (ORDER BY ttfa_ms))::int AS p95_ms
    FROM dw.fact_playback f JOIN dw.synthetic_run_manifests m
      ON f.context_id LIKE 'synthetic:' || m.run_id::text || ':%'
    WHERE f.data_origin = 'synthetic' AND m.is_active AND m.dataset_id = $1 AND is_started AND ttfa_ms >= 0`,
  'discovery_playback_coverage_v1': 'Use getCuratedShelves plus static Discover audio and external-link shelves. Apply the 16-entry cap to audio shelves only. Count unique provider and track IDs. Numerator requires in-app audio, analytics_allowed=true, and a provider supported by the emitter.',
  'beta_publication_gate_v1': 'Product beta metrics are withheld from this report until a separately reviewed release confirms provenance, consent and sample sufficiency.'
} as const;

type QueryId = keyof typeof queries;
type Source = 'public_dataset' | 'synthetic' | 'synthetic_fixture' | 'real_beta' | 'catalog_metadata';
type FilterValue = string | number | boolean | null;
export type ReportNumber = {
  value: number | null;
  data_origin: Source;
  n: number | null;
  filter: Record<string, FilterValue>;
  generated_at: string;
  query_id: QueryId;
  unit: 'listens' | 'accounts' | 'plays' | 'percent' | 'ms' | 'tracks' | 'percentage_points' | 'percentage_points_per_second';
  status: 'measured' | 'no_data' | 'withheld';
};
export type ReportNumbers = {
  schema_version: 1;
  generated_at: string;
  queries: typeof queries;
  numbers: Record<string, ReportNumber>;
};

export function snapshotDigest(input: string): string {
  return createHash('sha256').update(input.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function evidence(key: string, metric: ReportNumber): string {
  return `\`${key}\` · \`${metric.query_id}\``;
}

function valueOf(metric: ReportNumber, fractionDigits = 0): string {
  return metric.value === null ? 'Chưa có dữ liệu đủ điều kiện' : metric.value.toLocaleString('vi-VN', {maximumFractionDigits: fractionDigits});
}

export function renderReport({numbers, generated_at}: ReportNumbers): string {
  const catalog = numbers.catalog_coverage;
  const publicListens = numbers.public_listens;
  const publicAccounts = numbers.public_accounts;
  const publicCohorts = Object.entries(numbers).filter(([key]) => /^public_w1_\d{4}-\d{2}-\d{2}$/.test(key));
  const publicSegments = Object.entries(numbers).filter(([key]) => key.startsWith('public_segment_'));
  const w1 = numbers.synthetic_w1_all;
  const p50 = numbers.synthetic_ttfa_p50;
  const p95 = numbers.synthetic_ttfa_p95;
  const cohorts = Object.entries(numbers).filter(([key]) => /^synthetic_w1_\d{4}-\d{2}-\d{2}$/.test(key));
  const effects = Object.entries(numbers).filter(([key]) => key.startsWith('synthetic_effect_'));
  const simulations = Object.entries(numbers).filter(([key]) => key.startsWith('synthetic_simulation_'));

  return `# Báo cáo phân tích SW Music

Báo cáo sinh từ [numbers.json](../reports/numbers.json) lúc \`${generated_at}\`. Mỗi mã số trỏ tới bộ lọc, cỡ mẫu, nguồn và mã truy vấn trong snapshot.

## Kết quả sản phẩm

**Chưa có dữ liệu beta đủ điều kiện công bố.** Báo cáo công khai giữ KPI sản phẩm ở trạng thái chờ duyệt nguồn gốc, đồng ý thu thập và cỡ mẫu. Mã \`beta_product_metrics\`, nguồn \`real_beta\`.

## Độ phủ đo lường của danh mục

Nguồn \`catalog_metadata\`. ${catalog.value === null ? 'Danh mục trong phạm vi đang trống.' : `Có **${catalog.filter.eligible_tracks}/${catalog.n} bài** có khả năng ghi telemetry (**${valueOf(catalog, 2)}%**).`} ${evidence('catalog_coverage', catalog)}.

Phạm vi gồm các kệ bài hát tại Khám phá của khách, kể cả kệ mở YouTube. Mẫu số đếm bài duy nhất theo nhà cung cấp và ID. Nhạc trên máy và thẻ album nằm ngoài mẫu. Chỉ số này đo khả năng ghi theo metadata. Đồng ý thu thập và điều kiện phiên người dùng được kiểm tra riêng.

## Mẫu đối chiếu ListenBrainz

Nguồn \`public_dataset\`. ${publicListens.value === null || publicAccounts.value === null ? 'Chưa có mẫu đạt ngưỡng kiểm tra từ dump công khai chính thức.' : `**${valueOf(publicListens)} lượt nghe sau kiểm tra từ ${valueOf(publicAccounts)} tài khoản** trong cửa sổ \`${publicListens.filter.window_start}\` đến \`${publicListens.filter.window_end}\` (UTC).`} ${evidence('public_listens', publicListens)} · ${evidence('public_accounts', publicAccounts)}.

W1 quan sát dùng lần nghe đầu tiên xuất hiện sau cửa sổ rửa, với ngày rửa và cỡ mẫu tối thiểu lưu trong bộ lọc. Mỗi tỷ lệ đủ mẫu có khoảng tin cậy Wilson. Tài khoản ListenBrainz tự ghi nhận lịch sử và có thể đã hoạt động trước cửa sổ. Kết quả chỉ mô tả mẫu công khai.

${publicCohorts.length ? `| Tuần bắt đầu (UTC) | Đủ quan sát N | Bị cắt cửa sổ | W1 | KTC Wilson | Mã số và truy vấn |
| --- | ---: | ---: | ---: | ---: | --- |
${publicCohorts.map(([key, row]) => `| ${row.filter.cohort_week} | ${row.n} | ${row.filter.right_censored_accounts} | ${row.value === null ? 'Chưa đủ N' : `${valueOf(row, 2)}%`} | ${row.value === null ? '—' : `${row.filter.ci_low_pct}%–${row.filter.ci_high_pct}%`} | ${evidence(key, row)} |`).join('\n')}` : 'Chưa có cohort công khai để báo cáo.'}

${publicSegments.length ? `| Nhãn hành vi | Tài khoản | Tỷ trọng mẫu | KTC Wilson | Mã số và truy vấn |
| --- | ---: | ---: | ---: | --- |
${publicSegments.map(([key, row]) => `| ${row.filter.segment} | ${row.filter.segment_accounts ?? 'Chưa đủ N'} | ${row.value === null ? '—' : `${valueOf(row, 2)}%`} | ${row.value === null ? '—' : `${row.filter.ci_low_pct}%–${row.filter.ci_high_pct}%`} | ${evidence(key, row)} |`).join('\n')}

Phân khúc là nhãn mô tả theo ngưỡng trong từ điển chỉ số. Độ ổn định của nhãn còn chờ kiểm tra.` : 'Chưa có phân khúc công khai để báo cáo.'}

## Kiểm chứng phương pháp

Nguồn \`synthetic\`. Bảng dùng dữ liệu mô phỏng với bộ lọc hiển thị trong snapshot. Tỷ lệ dưới đây kiểm tra cách tính W1 trên dữ liệu có sẵn.

| Tuần bắt đầu (UTC) | Đủ quan sát N | Quay lại W1 | Bị cắt cửa sổ | W1 | Mã số và truy vấn |
| --- | ---: | ---: | ---: | ---: | --- |
${cohorts.map(([key, metric]) => `| ${metric.filter.cohort_week} | ${metric.n} | ${metric.filter.returned_accounts} | ${metric.filter.right_censored_accounts} | ${metric.value === null ? 'Chưa đủ quan sát' : `${valueOf(metric, 2)}%`} | ${evidence(key, metric)} |`).join('\n') || '| Chưa nạp dữ liệu mô phỏng | — | — | — | \`lb_w1_v1\` |'}

W1 gộp ${w1.value === null ? 'chưa có mẫu đủ điều kiện' : `đạt **${w1.filter.returned_accounts}/${w1.n}, ${valueOf(w1, 2)}%**`}. ${evidence('synthetic_w1_all', w1)}.

Kiểm tra TTFA của lượt mô phỏng ${p50.value === null || p95.value === null ? 'chưa có lượt phát hợp lệ' : `cho P50 **${valueOf(p50)} ms**, P95 **${valueOf(p95)} ms** trên **N=${p50.n}** lượt bắt đầu có TTFA hợp lệ`}. ${evidence('synthetic_ttfa_p50', p50)} · ${evidence('synthetic_ttfa_p95', p95)}.

${effects.length ? `### Hiệu ứng cài sẵn và khôi phục

Nguồn \`synthetic\`. Dữ liệu được đưa qua reducer và đối chiếu manifest hoạt động. Khoảng tin cậy dùng sai số chuẩn gom cụm theo người dùng mô phỏng.

| Kiểm tra | Cài sẵn | Khôi phục | Khoảng tin cậy | Đơn vị | N lượt và cụm | Mã số |
| --- | ---: | ---: | --- | --- | --- | --- |
${effects.map(([key, row]) => `| ${row.filter.effect} | ${row.filter.true_effect} | ${valueOf(row, 3)} | [${row.filter.ci_low}, ${row.filter.ci_high}] | ${row.unit} | ${row.n} lượt, ${row.filter.clusters} cụm | ${evidence(key, row)} |`).join('\n')}

### Kiểm chứng power và hiệu chỉnh khoảng tin cậy

Nguồn \`synthetic\`. Các lần mô phỏng Bernoulli độc lập kiểm tra phương pháp thống kê. Mỗi lần dùng đơn vị độc lập theo số tài khoản trong mỗi nhánh. Chi tiết thiết kế và giới hạn lưu trong [validation JSON](../reports/synthetic-validation.json).

| Kịch bản | N mỗi nhánh | Số lần | Tỷ lệ bác bỏ H0 | Mức phủ KTC | Mã số |
| --- | ---: | ---: | ---: | ---: | --- |
${simulations.map(([key, row]) => `| ${row.filter.scenario} | ${row.filter.n_per_arm} | ${row.n} | ${valueOf(row, 2)}% | ${row.filter.coverage_pct}% | ${evidence(key, row)} |`).join('\n')}

Power đo được ở cỡ mẫu công thức tối thiểu vẫn cần đối chiếu mục tiêu trong bộ lọc. Giữ cả kết quả đó để đánh giá sai số Monte Carlo và thiết kế cỡ mẫu thực tế.` : 'Chưa có tệp kiểm chứng hiệu ứng phù hợp với manifest hiện hành.'}

## Chưa thể kết luận

Chưa có bằng chứng để ước lượng hiệu quả phát nhạc hay khả năng giữ chân của SW Music trên người dùng thử. Benchmark đề xuất và phân khúc người nghe cần mẫu công khai đủ cỡ và có thiết kế ngoài thời gian. Độ phủ danh mục cũng chưa cho biết người dùng đã nhìn thấy hay phát những bài nào.

## Quyết định tiếp theo

Kiểm tra đường thu dữ liệu beta từ đồng ý trên server đến phân loại tài khoản, reducer và dashboard. Chọn một vấn đề chất lượng phát để đo trước và sau khi sửa, công bố cỡ mẫu và khoảng tin cậy. Khi mẫu ListenBrainz đủ lớn, dùng cửa sổ rửa để ước lượng quay lại sau lần nghe đầu quan sát được.

Chạy \`npm run reports:build\`, \`npm run reports:notebook\` và \`npm run reports:audit\` để tái tạo báo cáo và [notebook](../notebooks/sw_music_analytics.ipynb).
`;
}
