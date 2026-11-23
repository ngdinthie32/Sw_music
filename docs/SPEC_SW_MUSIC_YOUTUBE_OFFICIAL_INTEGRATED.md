# Spec Tổng Thể: Tìm Kiếm, Quản Lý & Phát Nhạc YouTube Official Trên SW Music

**Ngày cập nhật:** 21/11/2026  
**Trạng thái:** Đang triển khai  
**Môi trường mục tiêu:** Chạy cục bộ (Local Development) · Trải nghiệm chuẩn Spotify Web Player

---

## 1. Tầm nhìn & Mục tiêu cốt lõi

SW Music được xây dựng như một bản sao hoàn thiện của Spotify chạy trên nền web cục bộ:
1. **Âm nhạc thuần túy (Music Only):** Chỉ cho phép phát các bản ghi âm nhạc chính thức (**Official Audio**, **Art Track**, **Official MV** từ kênh chính thức của nghệ sĩ/nhà phát hành). Loại bỏ 100% video giải trí, vlog, gaming, reaction, podcast, clip ngoài luồng (như sự cố video MrBeast).
2. **Trải nghiệm phát nhạc Spotify mượt mà:**
   - Trình phát tối màu (Spotify Dark Theme `#121212`, accent `#1ed760`).
   - Chế độ phát âm thanh nền (headless audio player), không vướng quảng cáo hay khung hình thừa.
   - Tự động bỏ qua lỗi nhúng (mã 101/150 khi video bị hãng đĩa tắt quyền nhúng) trong 200ms để chuyển sang bài tiếp theo, không ngắt quãng trải nghiệm nghe.
   - **Hàng đợi vô hạn (Infinite Queue):** Khi người dùng nghe gần hết danh sách, hệ thống tự động bổ sung bài hát mới từ kho nhạc tuyển chọn (autoplay pool), giữ nhạc phát liên tục không bao giờ dừng.
3. **Tìm kiếm đa tầng (Multi-tier Search):**
   - **Tầng 1 - Thư viện cá nhân:** Các tệp audio tải lên máy local.
   - **Tầng 2 - Kho nhạc Official đã kiểm duyệt:** Hơn 112 bài hát V-Pop, Pop quốc tế, K-Pop, Indie... Đã qua kiểm tra oEmbed 100% 200 OK, tìm kiếm tức thì theo tiếng Việt có dấu và không dấu.
   - **Tầng 3 - YouTube Search API theo yêu cầu:** Khi cấu hình `YOUTUBE_DATA_API_KEY`, tìm kiếm trực tiếp trên danh mục Music (category 10) của YouTube và chuẩn hóa metadata.
4. **Bảo toàn tính nhất quán của dữ liệu:**
   - Ảnh bìa, thời lượng, tiêu đề và nghệ sĩ lấy từ nguồn chính chủ.
   - Bảng ánh xạ `OFFICIAL_YOUTUBE_ID_MAP` đảm bảo các ID cũ/lỗi tự động được chuyển hướng sang bản official tương ứng.
   - Chuẩn hóa danh sách bài hát trong Album (sửa lỗi bài *Paint The Town Red* của album *Scarlet* bị gán nhầm vào album *Planet Her*).

---

## 2. Kiến trúc & Phân lớp hệ thống

```
┌─────────────────────────────────────────────────────────────┐
│                       Giao diện (Web)                       │
│  - Topbar Search (gợi ý local + YouTube official)           │
│  - Daily Mix (thay đổi hàng ngày theo thuật toán hash ngày) │
│  - Discovery View (các kệ nhạc V-Pop, K-Pop, US-UK, EDM)     │
│  - Queue Panel (Bot !play, danh sách Next Up, kéo thả)      │
│  - PlayerBar (Scrubber, Volume, Controls, Lyrics toggle)    │
└──────────────────────────────┬──────────────────────────────┘
                               │
                ┌──────────────┴──────────────┐
                ▼                             ▼
   ┌─────────────────────────┐   ┌──────────────────────────┐
   │ Native WebAudio Engine  │   │   YouTube Embed Player   │
   │ (Local audio / files)   │   │  (Audio-only Iframe API) │
   └─────────────────────────┘   └─────────────┬────────────┘
                                               │
                                 ┌─────────────┴────────────┐
                                 ▼                          ▼
                   ┌──────────────────────────┐ ┌──────────────────────┐
                   │ OFFICIAL_YOUTUBE_ID_MAP  │ │ Fastify Backend API  │
                   │ (Auto-heal bad/legacy IDs)│ │ - /api/youtube/resolve
                   └──────────────────────────┘ │ - /api/youtube/search │
                                                └──────────────────────┘
```

---

## 3. Các quy chuẩn triển khai chi tiết

### 3.1. Danh mục & Chuẩn hóa Album
- Mọi bài hát trong danh mục curated bắt buộc phải được kiểm định bằng YouTube oEmbed API (`status: 200`).
- Album *Planet Her* (Doja Cat) trong `curatedAlbums.ts` có 3 bài: *Woman*, *Kiss Me More*, và *Need to Know* (thay cho *Paint The Town Red* thuộc album *Scarlet*).
- Tiêu đề bài hát hiển thị sạch sẽ: loại bỏ các hậu tố như `(Official Music Video)`, `[MV]`, `Audio Visualizer`, `Lyric Video`.

### 3.2. Tìm kiếm trên thanh Search (Topbar)
- Nhập từ khóa: lọc ngay lập tức trên cả 2 nguồn:
  1. **Bài trong thư viện:** Các file âm thanh người dùng sở hữu.
  2. **Nhạc chính thức từ YouTube:** Các bài hát được tuyển chọn từ các nghệ sĩ hàng đầu.
- Hỗ trợ gõ không dấu (ví dụ: `son tung`, `dien vien moi`, `chung ta cua tuong lai` đều khớp đúng với bài tương ứng).
- Mỗi kết quả YouTube có nút **Phát ngay** và **Thêm vào hàng đợi**.

### 3.3. API Backend (`/api/youtube/search` & `/api/youtube/resolve`)
- `GET /api/youtube/resolve?q=...`:
  - Nhận video ID hoặc URL YouTube bất kỳ.
  - Tự động chuẩn hóa qua `OFFICIAL_YOUTUBE_ID_MAP`.
  - Trả về thông tin bài hát sạch sẽ, không lộ stream URL trực tiếp (tuân thủ kiểm thử hợp đồng).
- `GET /api/youtube/search?q=...`:
  - Nhận từ khóa tìm kiếm (tối đa 120 ký tự).
  - Sử dụng `YOUTUBE_DATA_API_KEY` nếu có, giới hạn trong danh mục Music (category 10).
  - Trả về danh sách ứng viên với trạng thái `ready` hoặc `missing_config` / `quota_exceeded`.

### 3.4. Xử lý sự cố IFrame & Nghe nhạc liên tục
- Khi YouTube IFrame API kích hoạt `onError` với mã `101` hoặc `150` (chặn nhúng):
  - Kích hoạt timer 200ms để tự động nhảy sang bài tiếp theo trong hàng đợi (`target.playVideoAt(slot + 1)`).
  - Đánh dấu video vào tập `unavailableIds` để không đưa lại vào đề xuất của phiên nghe hiện tại.
- Khi hàng đợi còn dưới 2 bài:
  - Tự động gọi `refillQueue(target)` kích hoạt `nextYouTubeSongs` lấy lô 6 bài ngẫu nhiên từ kho curated, ưu tiên các bài chưa nghe gần đây.

---

## 4. Kế hoạch xác minh & Tiêu chuẩn nghiệm thu
1. **Kiểm tra biên dịch:** `npm run typecheck` đạt 0 lỗi trên tất cả các package (`contracts`, `api`, `web`, `tools`).
2. **Kiểm tra Unit & Integration Tests:** 100% test files xanh (tối thiểu 143 tests passed).
3. **Kiểm tra Production Build:** `npm run build` thành công, bundle tối ưu.
4. **Kiểm tra người dùng thực tế:**
   - Mở app tại `http://localhost:5173`.
   - Tìm kiếm bài hát trên thanh Search.
   - Bấm phát bài hát bất kỳ từ Daily Mix hoặc Search.
   - Mở Queue, thêm bài, kiểm tra điều khiển play/pause/volume/next/prev.
