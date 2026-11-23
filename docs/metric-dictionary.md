# SW Music — Data Analyst Metric Dictionary & Tracking Plan

> **Phiên bản:** 1.0  
> **Phạm vi dữ liệu:** Data Warehouse (`dw`), Telemetry Collector (`telemetry`), Application Database (`app`)  
> Nguồn được lưu qua `data_origin`, bao gồm `real_beta`, `internal_dogfood`, `public_dataset`, `synthetic`, `synthetic_fixture`, `unknown` và `quarantined`.

---

## 1. Giới thiệu & Triết lý Đo lường

Tài liệu này định nghĩa chính xác tất cả các chỉ số đo lường kinh doanh (Business Metrics), công thức tính toán, mẫu số/tử số, các điều kiện loại trừ (exclusions) và ranh giới kiểm định chất lượng dữ liệu trong dự án SW Music.

Các chỉ số đi kèm nguồn, N, bộ lọc, thời điểm chạy và mã truy vấn. Trạng thái nguồn đo được hiện nay nằm trong bảng dưới đây.

| Chỉ số | Đo được ở tầng nào hiện nay | Điều kiện công bố |
| --- | --- | --- |
| Start Error Rate | Raw event và fact từ reducer cho nguồn Audius hoặc Jamendo đã duyệt | Tài khoản được phân loại, đồng ý trên server, mẫu đủ lớn |
| TTFA | `play_requested` đến `play_started` theo đồng hồ đơn điệu | Chỉ lượt đã bắt đầu và TTFA hợp lệ |
| Completion và Early Skip | Fact đã kết thúc, có thời lượng thực nghe từ heartbeat | Lát cắt beta tối thiểu 100 lượt, kèm CI và độ nhạy ngưỡng |
| W1 | ListenBrainz công khai đã xác thực manifest hoặc dữ liệu mô phỏng | Mẫu công khai đủ chuẩn, cửa sổ rửa 14 ngày và cửa sổ theo dõi đủ 14 ngày |
| Phân khúc hành vi | Timestamp ListenBrainz và tên nghệ sĩ/bản ghi | Tối thiểu 30 tài khoản trong mỗi nhóm công bố, kiểm tra độ ổn định còn chờ |
| NDCG và độ phủ đề xuất | Benchmark offline có nguồn và chia thời gian | Kết quả sản phẩm chờ dữ liệu thật, mô hình trong giao diện đang đóng băng |
| Độ phủ telemetry danh mục | Metadata các kệ Khám phá khách | Bài duy nhất theo nguồn và ID, nhạc trên máy và album ngoài phạm vi |

### 1.1. Ma trận Đo lường Nguồn nhạc 3 tầng (Database / Emitter / Collector)

| Nhà cung cấp (`provider`) | Tầng 1: Database (Metadata & Provenance) | Tầng 2: Emitter (Client Audio Engine) | Tầng 3: Collector (Telemetry Ingestion) | Ghi chú & Giấy phép |
| --- | --- | --- | --- | --- |
| **Audius** | Có trong `dw.catalog_tracks`, cờ `analytics_allowed = true` | Emitter hỗ trợ đầy đủ event lifecycle | Collector nhận, xác thực consent HMAC và ghi raw event | Nguồn thử nghiệm chính cho beta có đồng ý |
| **Jamendo** | Có trong `dw.catalog_tracks`, phân loại theo thể loại | Emitter phát stream URL hợp lệ | Collector nhận và ghi raw event nếu có consent | Hỗ trợ đo lường khi stream URL hợp lệ |
| **Incompetech** | 12 bản CC BY 4.0 đi kèm ([credits.txt](../apps/web/public/music/incompetech/credits.txt)) | Phát trực tiếp audio, cờ `analytics_allowed = false` | Collector chặn/không nhận sự kiện telemetry | Phục vụ nghe nhạc trực tiếp, miễn trừ thu telemetry |
| **YouTube** | Kệ đề xuất & đĩa đơn, liên kết ngoài / nhúng | Không emit sự kiện telemetry nội bộ | Collector không thu thập | Tuân thủ chính sách YouTube API |

---

## 2. Danh mục Chỉ số Sản phẩm & Trải nghiệm Âm nhạc (Playback KPIs)

### 2.1. Start Error Rate (%) — Tỷ lệ Lỗi Khởi tạo Phát

* **Mã chỉ số:** `KPI-PLAY-001`
* **Mục tiêu kinh doanh:** Đo lường độ tin cậy của hạ tầng streaming; phát hiện sự cố mạng, CDN hoặc token URL hết hạn trước khi bài hát kịp phát âm thanh đầu tiên.
* **Định nghĩa:** Tỷ lệ phần trăm các phiên yêu cầu nghe hợp lệ bị kết thúc bởi lỗi khởi tạo (`start_error`) so với tổng số phiên đủ điều kiện đã kết thúc (`is_eligible_attempt = true AND is_finalized = true`).
* **Công thức toán học:**
  $$\text{Start Error Rate} = \frac{\sum \mathbb{I}(\text{outcome} = \text{'start\_error'})}{\sum \mathbb{I}(\text{is\_eligible\_attempt} \land \text{is\_finalized})} \times 100\%$$
* **Điều kiện loại trừ (Exclusions):**
  * Các phiên bị hủy chủ động bởi người dùng trước khi âm thanh bắt đầu (`cancelled_before_start`).
  * Các phiên đang chờ xử lý (`pending`) hoặc thiếu sự kiện kết thúc sau thời hạn chờ (`censored`). Reducer dùng thời hạn chờ 10 phút trước khi bắt đầu và 30 phút sau khi bắt đầu.
* **Bảng & Cột dữ liệu:** `dw.fact_playback.outcome_status`, `dw.fact_playback.is_eligible_attempt`, `dw.fact_playback.is_finalized`.

---

### 2.2. TTFA (Time to First Audio) — Thời gian Đến Âm thanh Đầu tiên (p50, p95)

* **Mã chỉ số:** `KPI-PLAY-002`
* **Mục tiêu kinh doanh:** Đo độ trễ khởi động và khảo sát mối liên hệ với tỷ lệ rời bỏ.
* **Định nghĩa:** Thời gian (tính bằng milliseconds) từ lúc người dùng nhấn phát (`play_requested`) cho đến khi audio player kích hoạt sự kiện phát âm thanh đầu tiên (`play_started`).
* **Công thức thống kê:**
  $$\text{TTFA}_{p50} = \text{Percentile}_{50}(\text{ttfa\_ms} \mid \text{is\_started} = \text{true} \land \text{ttfa\_ms} \text{ IS NOT NULL})$$
  $$\text{TTFA}_{p95} = \text{Percentile}_{95}(\text{ttfa\_ms} \mid \text{is\_started} = \text{true} \land \text{ttfa\_ms} \text{ IS NOT NULL})$$
* **Điều kiện hợp lệ của mẫu số:**
  * Chỉ tính trên các phiên đã thực sự bắt đầu phát (`is_started = true`).
  * `ttfa_ms >= 0` và có đầy đủ cặp sự kiện `requested` - `started`.
* **Bảng & Cột dữ liệu:** `dw.fact_playback.ttfa_ms`.

---

### 2.3. Completion Rate (%) — Tỷ lệ Nghe Hết Bài

* **Mã chỉ số:** `KPI-PLAY-003`
* **Mục tiêu kinh doanh:** Đo lường độ tương thích của bài hát với gu người nghe và chất lượng danh sách phát/đề xuất.
* **Định nghĩa:** Tỷ lệ lượt đã bắt đầu phát và có thời lượng thực nghe đạt ít nhất `80%` thời lượng bài, trong tổng lượt đã bắt đầu và hoàn tất. Reducer đánh dấu hoàn tất khi đạt ngưỡng này.
* **Công thức toán học:**
  $$\text{Completion Rate} = \frac{\sum \mathbb{I}(\text{is\_completed} = \text{true})}{\sum \mathbb{I}(\text{is\_started} = \text{true} \land \text{is\_finalized} = \text{true})} \times 100\%$$
* **Điều kiện loại trừ (Exclusions):**
  * Các lượt chưa bắt đầu phát (`is_started = false`), bao gồm các yêu cầu chưa đến bước phát, lỗi khởi tạo `start_error`, hoặc người dùng hủy trước khi phát `cancelled_before_start`.
  * Các lượt chưa hoàn tất hoặc thiếu kết cục quan sát được sau khi bắt đầu (`is_finalized = false`, bao gồm `pending` và `censored` sau khi bắt đầu). Tỷ lệ thiếu kết cục này được thống kê riêng qua `censored_after_start_rate_pct` đặt cạnh mẫu số chuẩn.
  * Các lượt nghe vi phạm chất lượng dữ liệu (DQ quarantine) hoặc lượt nghe trên fact đã bị dọn telemetry thô theo retention mà không có sự kiện kết thúc trước đó (`raw_pruned_at IS NOT NULL`).
* **Bảng & Cột dữ liệu:** `dw.fact_playback.is_completed`, `dw.fact_playback.is_started`, `dw.fact_playback.is_finalized`.

---

### 2.4. Early Skip Rate (%) — Tỷ lệ Chuyển Bài Sớm (Hard Skip)

* **Mã chỉ số:** `KPI-PLAY-004`
* **Mục tiêu kinh doanh:** Đo lường tín hiệu phản hồi tiêu cực (negative explicit/implicit feedback) của người dùng đối với bài hát được chọn hoặc được tự động đề xuất.
* **Định nghĩa:** Tỷ lệ lượt bắt đầu phát, đã kết thúc, chưa đạt ngưỡng hoàn thành và có thao tác Next/Prev trước `min(15 giây, 20% thời lượng bài)`, trong tổng lượt đã bắt đầu và hoàn tất.
* **Công thức toán học:**
  $$\text{Early Skip Rate} = \frac{\sum \mathbb{I}(\text{is\_started} \land \text{is\_finalized} \land \text{is\_hard\_skip})}{\sum \mathbb{I}(\text{is\_started} \land \text{is\_finalized})} \times 100\%$$
* **Điều kiện loại trừ (Exclusions):**
  * Các lượt chưa bắt đầu phát (`is_started = false`), bao gồm các yêu cầu chưa đến bước phát, lỗi khởi tạo `start_error`, hoặc người dùng hủy trước khi phát `cancelled_before_start`.
  * Các lượt chưa hoàn tất hoặc thiếu kết cục quan sát được sau khi bắt đầu (`is_finalized = false`, bao gồm `pending` và `censored` sau khi bắt đầu). Tỷ lệ thiếu kết cục này được thống kê riêng qua `censored_after_start_rate_pct` đặt cạnh mẫu số chuẩn.
  * Các lượt nghe vi phạm chất lượng dữ liệu (DQ quarantine) hoặc lượt nghe trên fact đã bị dọn telemetry thô theo retention mà không có sự kiện kết thúc trước đó (`raw_pruned_at IS NOT NULL`).
* **Quy chuẩn Hard Skip:** `listened_ms < min(15000, 0.20 * track_duration_ms)`, chưa đạt ngưỡng hoàn thành, có sự kiện kết thúc và lý do `user_next`, `user_prev` hoặc `user_previous`. Nếu thiếu thời lượng bài, dùng ngưỡng 15 giây. Các ngưỡng 10/15/30 giây chỉ phục vụ phân tích độ nhạy bổ sung.
* **Bảng & Cột dữ liệu:** `dw.fact_playback.is_hard_skip`, `dw.fact_playback.listened_ms`.

---

## 3. Danh mục Chỉ số Giữ chân & Phân khúc Người dùng (Cohorts & Segmentation)

### 3.1. W1 Cohort Return Rate (%) — Tỷ lệ Người dùng Quay lại Tuần 1

* **Mã chỉ số:** `KPI-USER-001`
* **Mục tiêu kinh doanh:** Đo khả năng quay lại sau lần nghe đầu quan sát được. Khả năng dự báo LTV còn chờ kiểm chứng.
* **Định nghĩa:** Trong số các tài khoản có lần nghe đầu quan sát được vào một tuần nhất định ($W_0$) và **có đủ cửa sổ quan sát ít nhất 14 ngày**, tỷ lệ có ít nhất một lượt nghe từ ngày thứ 7 đến ngày thứ 13 kể từ mốc đó. Với mẫu công khai, chỉ tính lần nghe đầu sau 14 ngày rửa ở đầu cửa sổ. Nhãn mới ở đây là mới quan sát trong mẫu.
* **Công thức toán học:**
  $$\text{W1 Return Rate} = \frac{N(\text{user} \mid \text{eligible\_14d} \land \exists t \in [t_{\text{first}} + 7\text{d}, t_{\text{first}} + 14\text{d}): \text{listened}(t))}{N(\text{user} \mid \text{eligible\_14d})} \times 100\%$$
* **Điều kiện chống rò rỉ Right-Censoring (BẮT BUỘC):**
  * $\text{eligible\_14d} = \text{true} \iff t_{\text{first}} + 14\text{ days} \le T_{\text{observation\_end}}$.
  * Những người dùng mới tham gia sát ngày kết thúc quan sát ($< 14$ ngày) **BẮT BUỘC BỊ LOẠI KHỎI MẪU SỐ** (`n_right_censored_excluded`). Nếu gộp họ vào mẫu số, tỷ lệ quay lại sẽ bị kéo tụt giả tạo do người dùng chưa đủ thời gian để có cơ hội quay lại.
* **Bảng & Cột dữ liệu:** `dw.v_lb_w1_cohort_retention`, `dw.lb_listens`.

---

### 3.2. Behavioral Personas — Phân khúc Hành vi Người dùng

* **Mã chỉ số:** `KPI-USER-002`
* **Mục tiêu kinh doanh:** Cá nhân hóa trải nghiệm trang chủ và tối ưu thuật toán đề xuất theo từng nhóm hành vi.

| Phân khúc | Tiêu chí Định lượng (SQL Conditions) | Ý nghĩa Hành vi |
|---|---|---|
| **Diverse Explorer** | `total_listens >= 10` $\land$ `recency_days <= 7` $\land$ `artist_diversity_ratio >= 0.60` | Người nghe có gu rộng, chủ động khám phá nhiều nghệ sĩ mới. Nhóm này phản hồi tốt với thuật toán khám phá (Discovery Recommender). |
| **Repeat Loyalist** | `total_listens >= 10` $\land$ `recency_days <= 7` $\land$ `repeat_listen_ratio >= 0.40` | Người nghe trung thành với một số bài hit / playlist quen thuộc. Thích nghe đi nghe lại. |
| **At-Risk / Dormant** | `recency_days > 10` | Người dùng đã từng nghe nhưng không còn quay lại trong 10+ ngày qua. Cần can thiệp re-engagement. |
| **Casual / Steady** | Các trường hợp còn lại | Người nghe vãng lai, lượt nghe phân bổ vừa phải, chưa thể hiện cực đoan về độ đa dạng hay lặp lại. |

* **Công thức chỉ số thành phần:**
  * $\text{Artist Diversity Ratio} = \frac{\text{Count Distinct Artist Keys}}{\text{Total Listens}}$
  * $\text{Repeat Listen Ratio} = \frac{\text{Total Listens} - \text{Count Distinct Recording Keys}}{\text{Total Listens}}$
  * $\text{Recency Days} = \max(0, \lfloor T_{\text{observation\_end}} - T_{\text{last\_listen}} \rfloor_{\text{days}})$

---

## 4. Danh mục Chỉ số Đánh giá Mô hình Đề xuất (Recommender Offline Benchmarks)

* **Thiết kế Thử nghiệm:** Time-Split Cross Validation (Huấn luyện trên tập Train trước thời điểm $T_{\text{split}}$, kiểm thử trên tập Test sau $T_{\text{split}}$).
* **Mẫu đánh giá:** Chỉ người dùng hoạt động ở cả 2 tập ($\text{Train} \cap \text{Test}$).

### 4.1. NDCG@10 (Normalized Discounted Cumulative Gain tại Top 10)

* **Mục tiêu:** Đánh giá chất lượng xếp hạng (ranking quality). Đề xuất đúng bài hát ở vị trí cao nhất (Rank 1, 2) được thưởng điểm cao hơn vị trí thấp (Rank 9, 10).
* **Công thức:**
  $$\text{DCG@10} = \sum_{i=1}^{\min(10, |R|)} \frac{\mathbb{I}(R_i \in \text{GroundTruth})}{\log_2(i + 1)}$$
  $$\text{NDCG@10} = \frac{\text{DCG@10}}{\text{IDCG@10}}$$
  với $\text{IDCG@10}$ là điểm DCG lý tưởng nếu tất cả bài hát liên quan đều được xếp đầu danh sách.

---

### 4.2. Catalog Coverage (%) — Tỷ lệ Bao phủ Danh mục

* **Mục tiêu:** Đo lường mức độ công bằng và khả năng đưa các bài hát "long-tail" đến người nghe, tránh bẫy "bong bóng phổ biến" (Popularity Bias).
* **Công thức:**
  $$\text{Catalog Coverage} = \frac{|\bigcup_{u \in \text{EvalUsers}} \text{Top10}(u)|}{|\text{Catalog Tracks}|} \times 100\%$$

---

## 5. Bảng Đối chiếu Nguồn gốc Dữ liệu (Data Provenance Contract)

| Phân tầng Nguồn gốc (`data_origin`) | Mục đích Sử dụng | Ràng buộc Xác thực & Bảo vệ Quyền riêng tư |
|---|---|---|
| `real_beta` | Đo lường người dùng thử được quản lý trong đợt beta | Phiên hợp lệ, phân loại tài khoản bên server, đồng ý có phiên bản và khóa HMAC. KPI công khai chờ xác minh mẫu. |
| `internal_dogfood` | Kiểm tra sử dụng nội bộ | Cùng cơ chế đồng ý tài khoản, báo cáo nguồn riêng. |
| `public_dataset` | Quan sát hành vi trên mẫu ListenBrainz | Mẫu từ dump chính thức, manifest, checksum và giả danh hóa trước import. Mỗi nhóm công bố cần N đủ. |
| `synthetic` | Kiểm chứng phương pháp | Có seed và ground truth, phải ghi rõ giả định và kết quả đối chiếu. |
| `synthetic_fixture` | Kiểm thử hồi quy phần mềm | Dữ liệu cố định đi kèm bộ mã. |
| `quarantined` / `unknown` | Kiểm tra dữ liệu cũ và nguồn chưa xác minh | Bị loại khỏi KPI sản phẩm. |
