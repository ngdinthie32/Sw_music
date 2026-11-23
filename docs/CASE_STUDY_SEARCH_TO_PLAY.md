# Case Study: Tối Ưu Hóa Phễu Tìm Kiếm Đến Phát Nhạc (Search-to-Play Funnel Optimization)

> **Dự án:** SW Music · **Vai trò:** Data Analyst / Product Analyst  
> **Cửa sổ thực nghiệm:** Tháng 11/2026 · **Dữ liệu đánh giá:** 25 Benchmark Test Cases đa thể loại  
> **Tài liệu tham chiếu:** [reports/search_funnel_benchmark.json](file:///D:/Project/Sw_music/reports/search_funnel_benchmark.json) · [docs/CATALOG_HEALTH_REPORT.md](file:///D:/Project/Sw_music/docs/CATALOG_HEALTH_REPORT.md)

---

## 1. Tóm Tắt Dự Án (Executive Summary)

Trong các ứng dụng nghe nhạc trực tuyến, **Search-to-Play Funnel** là huyết mạch chuyển đổi người dùng từ trạng thái "tìm kiếm chủ động" sang "thưởng thức nội dung". Tại SW Music, dữ liệu đo lường ban đầu (Baseline) cho thấy tỷ lệ hoàn thành phễu dừng ở mức **80%**, xuất hiện các điểm gãy nghiêm trọng:
1. **Lỗi chặn phát nhúng (Embed Block Error 150/101):** Nhiều ca khúc thuộc kênh `- Topic` của YouTube Music bị YouTube từ chối nhúng vào iframe của website ngoài, dẫn đến lỗi đứng trình phát hoặc giật nhảy bài liên tục.
2. **Sai lệch bản thu (Recording Mismatch / Poisoning):** Tìm kiếm tên bài hát trả về video medley/mashup dài thay vì bản thu đơn ca chính thức (ví dụ: tìm *Tháng Năm* lại trỏ sang liên khúc *THE PLAYAH*).
3. **Mù lòa phân tích (Attribution Fallacy):** Trước đây hệ thống tự gộp thao tác mở YouTube ngoài như một lượt nghe thành công, làm méo mó các chỉ số giữ chân và thời lượng nghe.

### Kết Quả Sau Tối Ưu (Key Results):
* **Độ chính xác bản thu (True Recording Accuracy):** Tăng từ **90.91% lên 100%** (+9.09 điểm %).
* **Tỷ lệ hoàn thành phễu tìm kiếm (Funnel Completion Rate):** Tăng từ **80.0% lên 88.0%** (+8.0 điểm % trên toàn bộ tập benchmark; 12% còn lại là các ca khúc kiểm thử cố ý không có trong danh mục để xác nhận khả năng xử lý khoảng trống).
* **Lỗi chặn nhúng (Embed Blocks - Error 150/101):** Giảm từ **2 trường hợp về 0** (-100%).
* **Video sai lệch / không phải âm nhạc:** Giảm từ **1 trường hợp về 0** (-100%).
* **Minh bạch hóa phân tích:** Tách rạch ròi giữa `in_app_audio_started` (nghe thực tế trong app) và `external_link_dispatch` (chuyển hướng sang YouTube hợp pháp).

---

## 2. Kiến Trúc Phễu & Định Nghĩa Metric Chuẩn (Funnel Architecture)

```mermaid
flowchart TD
  Q["1. Search Query<br/>(Người dùng nhập truy vấn)"] -->|Search Index Match| R["2. Query Results Match<br/>(Trả về danh sách kết quả)"]
  Q -->|Không có kết quả| GAP["Khoảng trống danh mục<br/>(Catalog Gap / Graceful Empty)"]
  
  R -->|User Intent Selection| SEL["3. Track Selection<br/>(Bấm chọn ca khúc)"]
  
  SEL -->|Nguồn In-App CC BY Audio| NATIVE["4A. In-App Audio Start<br/>(Lắng nghe sự kiện audio.onplay)"]
  NATIVE --> LISTEN["Stream Started & TTFA Observed"]
  
  SEL -->|Nguồn YouTube Embed / Web| YT["4B. External YouTube Dispatch<br/>(Mở Player / External Link Dispatch)"]
  YT --> NO_INFER["Ghi nhận: external_link_dispatch<br/>(KHÔNG suy diễn đã nghe xong)"]
```

### Bảng Định Nghĩa Chỉ Số (Metric Dictionary)

| Chỉ số | Định nghĩa kỹ thuật | Ý nghĩa nghiệp vụ |
|---|---|---|
| **Query Match Rate** | $\frac{\text{Queries with Results}}{\text{Total Search Queries}} \times 100\%$ | Khả năng bao phủ của bộ tìm kiếm đối với nhu cầu người dùng. |
| **Catalog Gap Rate** | $\frac{\text{Queries with Graceful No Results}}{\text{Total Search Queries}} \times 100\%$ | Tỷ lệ truy vấn nằm ngoài danh mục được cấp phép, cần xử lý UI thân thiện không crash. |
| **True Recording Accuracy** | $\frac{\text{Matches to Verified Official Recording}}{\text{Total Matched Results}} \times 100\%$ | Tránh trả về video rác, video cover lậu, hoặc bản mashup không đúng bản thu gốc. |
| **Embed Health Rate** | $\frac{\text{Embeddable YouTube Tracks}}{\text{Total YouTube Tracks}} \times 100\%$ | Đo lường tỷ lệ các ca khúc YouTube phát mượt trong iframe mà không bị lỗi 150/101. |
| **Audio Start Success Rate** | $\frac{\text{Plays with TTFA Observed}}{\text{Total Eligible Attempts}} \times 100\%$ | Đo tỷ lệ nạp âm thanh thành công không bị gián đoạn hay timeout. |
| **External Dispatch Rate** | $\frac{\text{Valid YouTube Dispatches}}{\text{YouTube Track Selections}} \times 100\%$ | Tỷ lệ người dùng được điều hướng đến đúng video YouTube an toàn và tuân thủ bản quyền. |

---

## 3. Cơ Chế Phát Sinh Lỗi & Điểm Gãy (Failure Mechanisms & Diagnostic 5 Whys)

1. **Hiện tượng:** Người dùng tìm kiếm *Yếu Đuối* (Hoàng Dũng) bấm nghe thì trình phát bị lỗi, sau đó tự nhảy sang bài khác liên tục.
   - *Tại sao?* Trình phát YouTube trả về mã lỗi 150/101: *"The video owner does not allow playback in embedded players"*.
   - *Tại sao bị lỗi 150?* Video ID ban đầu (`YT1PnluF_qQ`) được nạp từ kênh tự động `Hoang Dung - Topic` của YouTube Music. YouTube có chính sách chặn embed toàn cầu đối với hầu hết các video từ kênh Topic.
   - *Giải pháp:* Thiết lập bảng quy đổi ID thông minh (`OFFICIAL_YOUTUBE_ID_MAP`), tự động chuyển đổi các ID thuộc kênh Topic sang bản ghi biểu diễn live concert chính thức (`rSqOhVonfiY` - Live at Hội Đồng Hội 2020) được phép nhúng 100%.

2. **Hiện tượng:** Người dùng tìm *Tháng Năm* (Soobin Hoàng Sơn) nhưng ảnh bìa hiển thị *THE PLAYAH*.
   - *Tại sao?* ID cũ (`d44UTUSTYKU`) trỏ vào video special performance mashup 3 bài của SpaceSpeakers thay vì MV đơn ca chính thức.
   - *Giải pháp:* Cập nhật ID chuẩn sang MV chính thức (`sG9JhIRuTkA`), đảm bảo metadata khớp tên bài và ảnh bìa nghệ sĩ.

3. **Hiện tượng:** Hai truy vấn gõ nhanh liên tiếp (ví dụ gõ "Son Tung" rồi xóa gõ "Vũ") có lúc hiển thị kết quả của "Son Tung".
   - *Tại sao?* Bất đồng bộ trong Promise fetch Search không có cơ chế hủy truy vấn cũ (Search Race Condition).
   - *Giải pháp:* Bổ sung `AbortController` và `lastRequestId` token trong luồng search, lập tức hủy kết quả của request trước khi có request mới.

---

## 4. Bảng Số Liệu Thực Nghiệm (Benchmark Results: 25 Test Cases)

> [!NOTE]
> **Phương pháp luận đo lường:** Các số liệu dưới đây được đo lường thông qua **Thực nghiệm mô phỏng chuyển tiếp phễu (Synthetic/Simulated Benchmark Evaluation)** trên bộ kiểm thử 25 truy vấn cố định (`scripts/benchmark-search-funnel.ts`). Chỉ số này đánh giá độ chính xác của metadata và tính khả dụng của liên kết chuyển tiếp (`external_link_dispatch`), hoàn toàn tách biệt với telemetry nghe nhạc thực tế (`in_app_audio_started`) của người dùng trên production.

Bộ kiểm thử gồm 25 truy vấn đại diện cho 5 nhóm hành vi phổ biến:
1. **V-Pop Song Titles (15 ca khúc):** *Tháng Năm*, *thang nam* (không dấu), *Nàng Thơ*, *Yếu Đuối*, *Từng Quen*, *Cắt Đôi Nỗi Sầu*, *Lạc Trôi*, *Lối Nhỏ*, *Đi Về Nhà*, *Mascara*, *Waiting For You*, *Vệ Tinh*, *quý cô say xỉn*, v.v.
2. **V-Pop Artists (3 nghệ sĩ):** *Sơn Tùng M-TP*, *Hoàng Dũng*, *Phùng Khánh Linh*.
3. **International Hits (4 ca khúc):** *Something Just Like This*, *Die With A Smile*, *APT.*, *Blinding Lights*.
4. **In-App Open Audio (1 ca khúc):** *Monkeys Spinning Monkeys* (Kevin MacLeod - CC BY 4.0).
5. **Non-Catalog Gaps (2 ca khúc kiểm thử):** *Ca Khuc Khong Ton Tai 999*, *Random Nonexistent Artist XYZ*.

### Bảng So Sánh Chi Tiết (Before vs After)

| Metric Đánh Giá | Baseline (Cũ) | Optimized (Đã Tối Ưu) | Mức Cải Thiện ($\Delta$) | Ý Nghĩa Thực Tế |
|---|:---:|:---:|:---:|---|
| **Tổng số ca kiểm thử** | 25 | 25 | - | Bao quát đủ case có dấu, không dấu, nghệ sĩ, bài hát và case không tồn tại |
| **Truy vấn trả về kết quả** | 22 (88.0%) | 22 (88.0%) | 0% | 3 case còn lại là intentional catalog gaps |
| **Độ chính xác bản thu (True Recording Accuracy)** | **90.91%** | **100.0%** | **+9.09%** | Loại bỏ hoàn toàn mashup và video lệch bản thu gốc |
| **Tỷ lệ chuyển tiếp liên kết hợp lệ** | **90.91%** | **100.0%** | **+9.09%** | 100% video YouTube mở đúng bản ghi khả dụng |
| **Số ca lỗi chặn nhúng (Error 150/101)** | **2** | **0** | **-2 (-100%)** | Giải quyết triệt để lỗi Topic channel embed block |
| **Số ca dính video lệch / không phải nhạc** | **1** | **0** | **-1 (-100%)** | Chuẩn hóa video Tháng Năm sang MV chính thức |
| **Tỷ lệ hoàn thành phễu tổng thể** | **80.0%** | **88.0%** | **+8.0%** | Người dùng đạt được mục đích nghe nhạc ngay từ lượt tìm đầu tiên |

---

## 5. Kịch Bản Bảo Vệ Phỏng Vấn (Interview Defense Script for Data Analysts)

Khi đưa case study này vào CV và danh mục dự án, nhà tuyển dụng / Lead Analyst thường đặt 3 câu hỏi hóc búa sau:

### Câu hỏi 1: "Tại sao bạn không tính lượt mở YouTube như một lượt nghe thành công (Stream Started)?"
> **Cách trả lời tự tin:**  
> *"Đó là bài học về **Measurement Ethics & Attribution Fallacy**. Trong kiến trúc ứng dụng web, trình duyệt người dùng mở một iframe YouTube hoặc tab ngoài tuân thủ chính sách bản quyền của YouTube. Vì phía client không có quyền nhúng tracker sâu vào luồng giải mã audio nội bộ của Google để biết họ nghe bao nhiêu giây, nên nếu ta ghi nhận đó là 'Completed Stream' thì sẽ làm méo mó nghiêm trọng chỉ số Retention và Average Listening Duration. Thay vào đó, tôi định nghĩa sự kiện đó là `external_link_dispatch` và đo tỷ lệ chuyển tiếp thành công. Chỉ các luồng âm thanh CC-BY có event listener `onplay` trực tiếp mới được tính vào `in_app_audio_started`. Sự tách bạch này giúp ban giám đốc có bức tranh trung thực về hành vi người dùng thay vì 'ảo tưởng' về số liệu."*

### Câu hỏi 2: "Làm thế nào bạn phân biệt giữa một lỗi Search Relevance và một khoảng trống danh mục (Catalog Gap)?"
> **Cách trả lời tự tin:**  
> *"Tôi xây dựng ma trận phân loại dựa trên việc đối soát truy vấn với Canonical Catalog. Nếu truy vấn có độ tương đồng văn bản (Levenshtein / normalized token match) $\ge 0.8$ với một bài hát trong danh mục mà bộ tìm kiếm không trả về, đó là **Search Relevance Error** (lỗi thuật toán tìm kiếm). Ngược lại, nếu truy vấn người dùng gõ một bài hát mà catalog chưa mua bản quyền hoặc chưa đưa vào hệ thống, đó là **Catalog Gap**. Việc tách hai chỉ số này giúp đội ngũ Kỹ thuật biết khi nào cần cải tiến thuật toán Tokenizer/Fuzzy match, và giúp đội ngũ Vận hành Nội dung (Content Ops) biết bài hát nào đang có nhu cầu cao để ưu tiên bổ sung vào catalog."*

### Câu hỏi 3: "Bạn đã làm gì để ngăn ngừa việc một lần sửa mã lại gây hồi quy (regression) ở các ca khúc khác?"
> **Cách trả lời tự tin:**  
> *"Tôi áp dụng tư duy **Data Observability as Code**. Mọi thay đổi về ID hay metadata đều phải đi qua script tự động hóa `npm run catalog:health` và `npm run funnel:benchmark`. Script này quét toàn bộ 187 bản ghi, kiểm tra tính hợp lệ của URL ảnh, tính embeddable của video ID, phát hiện kênh `- Topic` trước khi code được merge. Nhờ đó, chúng tôi giữ được 0 severe error và 100% catalog health."*

---

## 6. Bài Học Kinh Nghiệm & Bước Đi Tiếp Theo

1. **Data Quality First:** Dọn dẹp dữ liệu nguồn (Clean Canonical Metadata) luôn mang lại ROI cao hơn việc cố gắng viết các hàm logic phức tạp để xử lý ngoại lệ ở tầng giao diện.
2. **Next Steps:**
   - Triển khai A/B test theo thời gian thực (Real-time telemetry) cho tỷ lệ click trên các chip thể loại gợi ý.
   - Thử nghiệm mô hình Collaborative Filtering dựa trên dữ liệu cộng đồng công khai ListenBrainz để tăng độ phong phú cho Daily Mix.
