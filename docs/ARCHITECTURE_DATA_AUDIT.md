# KIẾN TRÚC DỮ LIỆU & KIỂM TOÁN HỆ THỐNG (DATA ARCHITECTURE & AUDIT)

> **Tài liệu kiểm toán kiến trúc dữ liệu chi tiết** của nền tảng SW Music, mô tả toàn bộ mô hình dữ liệu 3NF, hồ sự kiện thô Telemetry, kho dữ liệu OLAP Fact Marts, cơ chế phân định nguồn gốc dữ liệu (Data Provenance) và các bài kiểm định chất lượng dữ liệu (SQL DQ Checks).

---

## 1. TỔNG QUAN HỆ THỐNG DỮ LIỆU

Hệ thống dữ liệu của **SW Music** được thiết kế theo nguyên lý phân tách trách nhiệm rõ ràng giữa **Tầng Giao dịch (OLTP)**, **Hồ Lưu trữ Sự kiện Thô (Event Lake)** và **Kho Dữ liệu Phân tích (OLAP Data Warehouse)**:

```mermaid
flowchart TD
    subgraph Producer["Tầng Tạo Dữ Liệu (Event Producer)"]
        Client[Trình duyệt Web Client]
        LB_File["ListenBrainz Fixture (.listens)"]
    end

    subgraph Ingestion["Tầng Thu Thập & Chuẩn Hóa (Ingestion Layer)"]
        API["Fastify API Collector\n(/api/events)"]
        LB_ETL["ListenBrainz ETL Pipeline\n(scripts/etl-listenbrainz.ts)"]
    end

    subgraph Storage["Cơ Sở Dữ Liệu PostgreSQL 16"]
        subgraph OLTP["Schema: app (3NF Catalog & Auth)"]
            Rec[app.recordings]
            Rel[app.releases]
            RelTrk[app.release_tracks]
            TrkSrc[app.track_sources]
            LicPol[app.license_policy]
            Users[app.account_users]
            Favs[app.account_favorites]
        end

        subgraph EventStore["Schema: telemetry (Raw Event Store)"]
            Events[("telemetry.events\n(Raw JSONB Events + Idempotency PK)")]
        end

        subgraph DW["Schema: dw (OLAP Marts & Facts)"]
            Watermark[dw.etl_watermarks]
            FactPlay[("dw.fact_playback\n(Grain: 1 row per play_id)")]
            LBListens[("dw.lb_listens\n(Standardized Historical Listens)")]
            RecomEval[dw.recommender_eval_metrics]
        end

        subgraph Views["Data Mart Views (BI & Dashboard Ready)"]
            V_KPI[dw.v_playback_kpi]
            V_Album[dw.v_album_analytics]
            V_Cohort[dw.v_cohort_retention]
            V_RFM[dw.v_user_rfm]
        end
    end

    Client -- "POST /api/events (Batch 1-100)" --> API
    API --> Events
    LB_File --> LB_ETL --> LBListens

    Events -- "Incremental SQL Reducer\n(Watermark Lookback 15m)" --> FactPlay
    FactPlay --> V_KPI
    Rel --> RelTrk --> V_Album
    Rec --> RelTrk
    LBListens --> V_Cohort
    LBListens --> V_RFM
    LBListens --> RecomEval
```

---

## 2. MÔ HÌNH DANH MỤC CHUẨN HÓA 3NF (MASTER CATALOG)

Nhằm giải quyết triệt để vấn đề phân mảnh siêu dữ liệu âm nhạc (Metadata Fragmentation) và bảo đảm tính toàn vẹn thứ tự đĩa phát hành, hệ thống áp dụng mô hình chuẩn hóa 3NF:

1. **`app.recordings`:** Thực thể bản thu âm trừu tượng. Lưu trữ tiêu đề chuẩn hóa (`canonical_title`), tên nghệ sĩ (`artist_name`), mã định danh quốc tế (`isrc`), thời lượng (`duration_ms`) và số lượt phát tích lũy (`play_count`).
2. **`app.releases`:** Thực thể album / EP / đĩa đơn phát hành. Lưu trữ tên phát hành (`release_title`), phân loại phát hành (`release_type`), ngày ra mắt (`release_date`), ảnh bìa và mã màu chủ đạo (`dominant_color_hex`).
3. **`app.release_tracks`:** Bảng quan hệ n-n giữa Album và Bản thu. Ràng buộc toàn vẹn duy nhất:
   $$\text{UNIQUE}(\text{release\_id}, \text{disc\_number}, \text{track\_number})$$
   Bảo toàn chính xác thứ tự nghe của từng đĩa nhạc.
4. **`app.track_sources`:** Nguồn phát trực tiếp cho từng bản thu từ các nhà cung cấp bên ngoài (`audius`, `jamendo`, `local`). Mỗi nguồn lưu trữ trạng thái kiểm duyệt (`review_status`), loại giấy phép (`license_type`), URL nguồn gốc và cờ cho phép phân tích (`analytics_allowed`).
5. **`app.license_policy`:** Bảng quy tắc kiểm duyệt bản quyền theo từng nhà cung cấp, ràng buộc điều kiện được phép phát (`allow_playback`) và ghi nhận telemetry (`allow_logging`).

---

## 3. PHÂN ĐỊNH NGUỒN GỐC DỮ LIỆU (DATA PROVENANCE AUDITING)

Mọi bảng Fact và View phân tích đều bắt buộc mang cột `data_origin` để người làm phân tích dữ liệu (Data Analyst) và hệ thống BI có thể phân tách rạch ròi giữa dữ liệu mô phỏng và dữ liệu thực tế:

| Nhãn `data_origin` | Định nghĩa & Mục đích sử dụng | Môi trường | Ràng buộc kiểm toán |
| :--- | :--- | :--- | :--- |
| **`synthetic_fixture`** | Dữ liệu nhân tạo tĩnh (như fixture 314 dòng ListenBrainz, bộ album demo 9 bài). | CI/CD, Test | Cố định, có thể tái tạo 100% qua các script seed. Không dùng để kết luận về thị trường thật. |
| **`internal_dogfood`** | Lượt nghe thử nghiệm nội bộ của đội ngũ phát triển SW Music. | Dev, Staging | Được gắn cờ `user_group = 'internal_dogfood'`. |
| **`public_dataset`** | Dữ liệu từ các tập dữ liệu mở cộng đồng (ListenBrainz, AcousticBrainz, MusicBrainz). | Analytics, Research | Dùng để nghiên cứu mô hình thuật toán gợi ý và phân tích cohort quy mô lớn. |
| **`real_beta`** | Dữ liệu phát sinh từ người dùng beta thật trên môi trường Production. | Production | **Chỉ được server đóng dấu** sau khi người dùng đồng ý thu thập dữ liệu và có phiên đăng nhập hợp lệ. Trình duyệt không được phép tự khai nhãn này. |
| **`unknown`** | Giá trị mặc định khi luồng dữ liệu chưa xác định được nguồn gốc. | Mọi môi trường | Bị loại bỏ khỏi các báo cáo KPI trọng yếu để bảo vệ tính chính xác. |

---

## 4. QUY TRÌNH ETL INCREMENTAL SQL REDUCER

Tệp kịch bản `scripts/etl-playback-fact.ts` kết hợp tệp SQL `data/sql/reduce_fact_playback.sql` đóng vai trò là Incremental Reducer chuyển đổi sự kiện thô thành bảng Fact:

1. **Watermark có cửa sổ lùi (15-Minute Lookback Window):**
   * Reducer đọc mốc `last_processed_at` từ `dw.etl_watermarks`.
   * Lùi lại 15 phút so với mốc watermark để bắt trọn các sự kiện đến trễ (late-arriving events do mất mạng, treo tab, thiết bị ngủ).
2. **Nguyên tắc Tính toán Thời gian Nghe (`listened_ms`):**
   * Thời gian nghe thực tế được tính bằng tích phân các khoảng thời gian giữa `play_started` / `play_resumed` và `play_paused` / `play_ended`.
   * Loại trừ hoàn toàn khoảng cách thời gian người dùng tua bằng thanh seekbar (`seek_completed`).
3. **Phân loại Kết quả Phát (Playback Outcome Classification):**
   * **`complete`:** Nghe $\ge 80\%$ thời lượng bài hoặc $\ge 30$ giây.
   * **`early_skip`:** Nghe $< \min(15\text{s}, 20\%\text{ duration})$ và chủ động bấm bỏ qua trước 30 giây.
   * **`partial`:** Nghe dở dang nhưng không thuộc nhóm early skip (ví dụ: nghe được 50% thời lượng rồi dừng).
   * **`abandoned`:** Đã yêu cầu phát (`play_requested`) nhưng bị hủy trước khi âm thanh bắt đầu phát ra (`cancelled_before_start`).

---

## 5. CÁC BÀI KIỂM ĐỊNH CHẤT LƯỢNG DỮ LIỆU TỰ ĐỘNG (AUTOMATED SQL DQ CHECKS)

Sau mỗi chu kỳ chạy ETL Reducer, hệ thống tự động kích hoạt 3 bài kiểm định chất lượng dữ liệu khắt khe:

```sql
-- DQ Check 1: Chống trùng lặp khóa Fact (Uniqueness Constraint)
SELECT COUNT(*) - COUNT(DISTINCT play_id) AS duplicate_plays FROM dw.fact_playback;
-- Kỳ vọng: duplicate_plays = 0

-- DQ Check 2: Kiểm tra giới hạn thời lượng nghe hợp lệ (Duration Bounds)
SELECT COUNT(*) AS invalid_durations FROM dw.fact_playback
WHERE listened_ms < 0 OR listened_ms > (track_duration_ms + 5000);
-- Kỳ vọng: invalid_durations = 0

-- DQ Check 3: Đối soát số lượng phiên phát (Reconciliation Gap)
SELECT
    (SELECT COUNT(DISTINCT (body->>'play_id')) FROM telemetry.events WHERE body ? 'play_id') -
    (SELECT COUNT(DISTINCT play_id) FROM dw.fact_playback) AS raw_to_fact_gap;
-- Kỳ vọng: raw_to_fact_gap = 0
```

---

## 6. BẢO MẬT HÀNG DỮ LIỆU (ROW LEVEL SECURITY - RLS)

Toàn bộ **20 bảng** trong cơ sở dữ liệu PostgreSQL đều được kích hoạt bảo vệ hàng cấp cơ sở dữ liệu (`ROW LEVEL SECURITY`):
* Các bảng nhạy cảm như `app.account_users`, `app.account_sessions`, `app.account_favorites` chỉ cho phép truy vấn và cập nhật trên phạm vi tài khoản của chính phiên làm việc hợp lệ.
* Tầng Telemetry và Data Warehouse được bảo vệ bằng các chính sách phân quyền nghiêm ngặt, ngăn chặn các truy vấn trái phép từ bên ngoài.
