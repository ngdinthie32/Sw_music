# HỢP ĐỒNG SỰ KIỆN TELEMETRY (PLAYBACK EVENT CONTRACT)

> **Tài liệu đặc tả hợp đồng dữ liệu cốt lõi** giữa Trình phát nhạc (Client Event Producer) và Bộ thu thập sự kiện (Fastify Ingestion Collector / PostgreSQL Storage) cho dự án SW Music.

---

## 1. MỤC ĐÍCH & PHẠM VI

Tài liệu này xác định giao thức thu thập sự kiện hành vi phát nhạc (playback telemetry) nhằm đảm bảo:
1. **Tính toàn vẹn & Chống ngộ độc dữ liệu (Anti-Poisoning):** Ngăn chặn trình duyệt tự xưng danh tính (`user_id`) hoặc tự khai nhãn dữ liệu thực (`data_origin = real_beta`).
2. **Đo lường thời gian thực tế chính xác (Precise Listening Time):** Sử dụng đồng hồ đơn điệu (`client_monotonic_ms`) để loại bỏ hoàn toàn các sai số do người dùng kéo thanh seekbar hoặc đổi giờ hệ thống.
3. **Phân tích hành vi & Tính toán KPI:** Cung cấp đầy đủ ngữ cảnh phát nhạc (`context_type`, `context_id`, `rank`) phục vụ đánh giá tính năng gợi ý và đo lường trải nghiệm người nghe.

---

## 2. ĐẶC TẢ PHONG BÌ SỰ KIỆN (EVENT ENVELOPE SCHEMA)

Mọi sự kiện gửi lên endpoint `POST /api/events` phải tuân thủ nghiêm ngặt Zod schema tại `packages/contracts/src/index.ts`:

| Tên trường | Kiểu dữ liệu | Bắt buộc | Mô tả & Ràng buộc |
| :--- | :--- | :--- | :--- |
| `event_id` | UUIDv4 | Có | Định danh duy nhất toàn cầu cho mỗi sự kiện. Khóa chính đảm bảo tính lũy nghiệm (idempotency, chống nạp trùng). |
| `schema_version` | String | Có | Cố định `'0.1'`. |
| `occurred_at` | ISO 8601 String | Có | Thời điểm ghi nhận sự kiện theo giờ UTC (ví dụ: `2026-11-16T12:00:00.000Z`). |
| `client_monotonic_ms` | Number ($\ge 0$) | Có | Đồng hồ đơn điệu `performance.now()`. Tăng liên tục trong phiên tab, không bị ảnh hưởng bởi thay đổi giờ đồng hồ máy tính. |
| `tab_id` | UUIDv4 | Có | Định danh phiên làm việc của tab trình duyệt hiện tại. |
| `sequence_no` | Integer ($\ge 1$) | Có | Số thứ tự tăng dần từ 1 cho mỗi sự kiện phát sinh trong cùng một `tab_id`. |
| `anonymous_id` | UUIDv4 | Có | Mã định danh thiết bị / trình duyệt ẩn danh lưu trong `localStorage`. |
| `user_id` | `null` | Có | **Bắt buộc `null` ở tầng client.** Client không được tự khai danh tính. Server sẽ tự động map `user_id` từ cookie phiên đăng nhập đã xác thực. |
| `play_id` | UUIDv4 | Có | Định danh một chu kỳ phát bài hát (bắt đầu từ khi yêu cầu phát tới khi kết thúc/chuyển bài). |
| `provider` | Enum | Có | Nguồn phát hợp lệ gồm `audius`, `jamendo`, `incompetech` và `local`. |
| `provider_track_id` | String (1–120 ký tự) | Có | UUID đối với `local`, chuỗi số với `jamendo`, mã bài từ Audius với `audius`, ISRC viết hoa với `incompetech`. |
| `environment` | Enum | Có | `'dev'` hoặc `'production'`. |
| `user_group` | Enum | Có | `'internal_dogfood'` hoặc `'external'`. |
| `is_synthetic` | Boolean | Có | Đánh dấu sự kiện là dữ liệu tổng hợp / fixture kiểm thử (`true`) hay sự kiện do người dùng tạo ra (`false`). |
| `data_origin` | Enum (Tùy chọn) | Không | Nhãn nguồn gốc: `'real_beta'`, `'internal_dogfood'`, `'public_dataset'`, `'synthetic'`, `'synthetic_fixture'`, `'unknown'`. |
| `event_type` | Enum | Có | Loại sự kiện (xem mục 3). |
| `payload` | Object | Có | Dữ liệu đặc thù tương ứng với từng loại `event_type`. |

---

## 3. DANH MỤC SỰ KIỆN & CẤU TRÚC PAYLOAD

### 3.1. `play_requested`
Ghi nhận khi người dùng bấm phát một bài hát hoặc hệ thống tự động chuyển bài.
```json
{
  "context_type": "album_detail",
  "context_id": "e8b5a001-7b02-4c22-b06f-123456789001",
  "rank": 1,
  "track_duration_ms": 186000
}
```
* `context_type`: Vị trí phát (`home_shelf`, `search_results`, `album_detail`, `playlist`, `queue_auto`, `search`, `list`, `queue`).
* `context_id`: Mã thực thể chứa bài hát (mã album, mã playlist hoặc mã kệ).
* `rank`: Thứ tự bài hát trong danh sách tại thời điểm bấm phát (1-based index).
* `track_duration_ms`: Thời lượng dự kiến của bài hát tính theo mili-giây.

### 3.2. `play_started`
Ghi nhận khi âm thanh thực sự bắt đầu phát ra từ trình duyệt (sự kiện `playing` đầu tiên của thẻ audio).
```json
{
  "position_ms": 0,
  "cumulative_playing_ms": 0
}
```

### 3.3. `play_heartbeat`
Sự kiện định kỳ (mỗi 15–30 giây) trong khi bài hát đang phát bình thường.
```json
{
  "position_ms": 30000,
  "cumulative_playing_ms": 30000,
  "player_state": "playing"
}
```

### 3.4. `play_paused` & `play_resumed`
Ghi nhận các trạng thái tạm dừng và tiếp tục phát.
```json
// play_paused
{
  "position_ms": 45200,
  "cumulative_playing_ms": 45200
}

// play_resumed
{
  "position_ms": 45200,
  "cumulative_playing_ms": 45200,
  "resume_reason": "user" // "user" | "buffer" | "seek"
}
```

### 3.5. `seek_completed`
Ghi nhận khi người dùng kéo thanh trượt thời gian (seekbar).
```json
{
  "from_ms": 12000,
  "to_ms": 65000,
  "cumulative_playing_ms": 12000
}
```
> **Nguyên tắc DA:** Kéo từ giây 12 lên giây 65 không được làm tăng thời gian nghe thực tế `cumulative_playing_ms`. `listened_ms` chỉ tính thời gian âm thanh thực sự phát ra tai người nghe.

### 3.6. `play_ended`
Ghi nhận khi chu kỳ phát kết thúc.
```json
{
  "position_ms": 186000,
  "cumulative_playing_ms": 186000,
  "reason": "track_ended"
}
```
Các lý do kết thúc (`reason`):
* `natural_end` / `track_ended`: Bản nhạc phát hết tự nhiên.
* `user_next`: Người dùng chủ động bấm nút bài kế tiếp (Next).
* `user_prev` / `user_previous`: Người dùng chủ động bấm nút bài trước (Previous).
* `track_changed` / `track_switched`: Người dùng chọn bấm phát một bài hát khác từ danh sách.
* `stopped`: Người dùng đóng trình phát hoặc dừng hẳn.

### 3.7. `playback_error`
Ghi nhận lỗi trong quá trình tải hoặc giải mã âm thanh.
```json
{
  "position_ms": 0,
  "cumulative_playing_ms": 0,
  "error_code": "network" // "aborted" | "network" | "decode" | "unsupported" | "not_allowed" | "unknown"
}
```

---

## 4. QUY TẮC KIỂM ĐỊNH & PHÒNG CHỐNG NGỘ ĐỘC (SECURITY & DATA INTEGRITY)

1. **Ràng buộc `user_id` nghiêm ngặt:**
   * Mọi event có `user_id != null` do client gửi lên đều bị **từ chối tức thì (HTTP 400)**.
   * Server khớp `X-SWMusic-Account` với phiên đăng nhập, kiểm tra đồng ý theo phiên bản chính sách và thay định danh bằng khóa HMAC riêng. Server bỏ `user_id` và `anonymous_id` trước khi lưu sự kiện theo tài khoản.
2. **Kiểm tra nhãn nguồn gốc (`data_origin`):**
   * Collector từ chối nhãn tự khai `real_beta` và `public_dataset`. Nhãn `real_beta` được xác lập trên production cho tài khoản `external` đã đồng ý và bài được phép đo. Nhãn beta cũ không xác minh được đưa sang `quarantined`.
   * Sự kiện gắn nhãn `synthetic` hoặc `synthetic_fixture` bắt buộc phải có `is_synthetic: true`.
3. **Định dạng nhà cung cấp (`provider`):**
   * Collector chấp nhận `audius`, `jamendo`, `incompetech` và `local` trong schema. Production yêu cầu nguồn và mã bài xuất hiện trong danh mục máy chủ với quyền đo lường đang bật.
   * Mã `provider_track_id` phải khớp với regex chuẩn của từng nhà cung cấp.
4. **Nạp theo lô (Batch Ingestion):**
   * Endpoint `POST /api/events` nhận mảng JSON chứa từ 1 đến 100 sự kiện (`batchSchema`).
   * Cơ sở dữ liệu dùng `ON CONFLICT (event_id) DO NOTHING` để bỏ sự kiện trùng. Ghi sự kiện, rút đồng ý và xóa dữ liệu theo tài khoản dùng cùng khóa trên bản ghi tài khoản để xác định thứ tự.

---

## 5. ĐẶC TẢ GOM CỤM DỮ LIỆU FACT (SQL REDUCER & MART DERIVATION)

Khi chạy `npm run etl:reduce`, reducer gom sự kiện theo `play_id` thành một dòng trong `dw.fact_playback`.

* `listened_ms` lấy giá trị lớn nhất hợp lệ của `payload.cumulative_playing_ms`. Trình phát tích lũy thời gian thực nghe bằng đồng hồ đơn điệu và loại thời gian pause cùng bước nhảy do seek.
* `completed` yêu cầu đã bắt đầu phát, thời lượng bài dương và `listened_ms >= 0.8 * track_duration_ms`.
* **`early_skip`:** Bản nhạc bị bỏ qua sớm khi:
  $$\text{listened\_ms} < \min(15,000\text{ ms}, 0.2 \times \text{track\_duration\_ms}) \quad \text{VÀ lý do kết thúc thuộc nhóm chủ động bỏ qua}$$
  *(Lưu ý: Nếu bài hát đã đạt điều kiện `completed`, hệ thống ưu tiên gán `completed = true`, tuyệt đối không gán nhầm là `early_skip`).*
* `outcome_status` dùng các giá trị `completed`, `early_skip`, `partial_play`, `start_error`, `playback_error`, `cancelled_before_start`, `pending` và `censored`.
* **`data_origin`:** Kế thừa từ nhãn nguồn gốc của sự kiện thô để đảm bảo truy vết dòng chảy dữ liệu (Data Lineage).
