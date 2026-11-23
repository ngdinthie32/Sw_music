# SW Music · Báo cáo sức khỏe danh mục (Catalog Health Report)

*Thời điểm kiểm tra:* `2026-11-23T16:32:42.141Z`

## 1. Tổng quan tình trạng danh mục

| Chỉ số | Số lượng | Tỷ lệ | Ghi chú |
|---|---|---|---|
| **Tổng số lượt bài quét** | **192** | 100% | Quét qua toàn bộ kệ biên tập & kệ mở |
| **Số bài độc nhất (Unique Tracks)** | **191** | 100% | Khử trùng lặp theo `provider:id` |
| **Nguồn phát trong app (In-App Streamable)** | **72** | 37.7% | Incompetech, Audius, Jamendo có stream URL |
| **Nguồn ngoài YouTube (External Link / Embed)** | **119** | 62.3% | Nhúng qua YouTube IFrame Player API |
| **Bài đạt chuẩn sức khỏe (Healthy Tracks)** | **191** | 100.0% | Không có lỗi nghiêm trọng (ID sai / Embed block) |
| **Tổng số mục cần lưu ý (Issues/Warnings)** | **73** | — | Gồm 0 lỗi, 73 cảnh báo, 0 thông tin |

---

## 2. Phân loại vấn đề phát hiện

* **Chặn phát nhúng (Topic Channel Error 150/101):** `0`
* **Mã ID YouTube không đúng định dạng:** `0`
* **Chuyển hướng ID cũ sang bản Official:** `0`
* **Lỗi ảnh bìa / Thiếu artwork:** `72`
* **Trùng lặp mã ID:** `1`
* **Trùng lặp tên bài & nghệ sĩ:** `0`

---

## 3. Danh sách chi tiết các mục cần xử lý

### 1. [WARNING] Anh Là Thằng Tồi - Phùng Khánh Linh (`pkl_anh_la_thang_toi`)
- **Phân loại:** `duplicate_id` (youtube)
- **Lý do:** Trùng lặp mã track ID: youtube:pkl_anh_la_thang_toi đã xuất hiện trong danh mục
- **Khuyến nghị xử lý:** Xóa hoặc gộp mục trùng lặp trong danh mục kệ
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 2. [WARNING] That Zen Moment - Kevin MacLeod (`incompetech:USUAN2400001`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 3. [WARNING] Morning - Kevin MacLeod (`incompetech:USUAN2300003`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 4. [WARNING] Evening - Kevin MacLeod (`incompetech:USUAN2300002`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 5. [WARNING] Ethereal Relaxation - Kevin MacLeod (`incompetech:USUAN2100031`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 6. [WARNING] Grand Dark Waltz Trio Vivace - Kevin MacLeod (`incompetech:USUAN2100027`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 7. [WARNING] Grand Dark Waltz Trio Allegro - Kevin MacLeod (`incompetech:USUAN2100026`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 8. [WARNING] Starting Out Waltz Vivace - Kevin MacLeod (`incompetech:USUAN2100024`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 9. [WARNING] Starting Out Waltz Allegretto - Kevin MacLeod (`incompetech:USUAN2100023`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 10. [WARNING] Adeste Fideles (Shorter) - Kevin MacLeod (`incompetech:USUAN2100022`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 11. [WARNING] Mesmerizing Galaxy - Kevin MacLeod (`incompetech:USUAN2300011`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 12. [WARNING] Galactic Rap - Kevin MacLeod (`incompetech:USUAN2300009`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 13. [WARNING] Equatorial Complex - Kevin MacLeod (`incompetech:USUAN2300008`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 14. [WARNING] Cloud Dancer - Kevin MacLeod (`incompetech:USUAN2300007`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 15. [WARNING] Brain Dance - Kevin MacLeod (`incompetech:USUAN2300006`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 16. [WARNING] Ethernight Club - Kevin MacLeod (`incompetech:USUAN2100002`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 17. [WARNING] Voxel Revolution - Kevin MacLeod (`incompetech:USUAN2000025`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 18. [WARNING] Newer Wave - Kevin MacLeod (`incompetech:USUAN2000024`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 19. [WARNING] Bleeping Demo - Kevin MacLeod (`incompetech:USUAN2000021`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 20. [WARNING] Vibing Over Venus - Kevin MacLeod (`incompetech:USUAN2300005`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 21. [WARNING] Space Jazz - Kevin MacLeod (`incompetech:USUAN2100030`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 22. [WARNING] On Hold for You - Kevin MacLeod (`incompetech:USUAN2000019`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 23. [WARNING] Night in Venice - Kevin MacLeod (`incompetech:USUAN1900056`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 24. [WARNING] Study And Relax - Kevin MacLeod (`incompetech:USUAN1900030`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 25. [WARNING] Fuzzball Parade - Kevin MacLeod (`incompetech:USUAN1900017`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 26. [WARNING] Past Sadness - Kevin MacLeod (`incompetech:USUAN1900007`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 27. [WARNING] Smooth Lovin - Kevin MacLeod (`incompetech:USUAN1700077`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 28. [WARNING] Hard Boiled - Kevin MacLeod (`incompetech:USUAN1700076`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 29. [WARNING] Boogie Party - Kevin MacLeod (`incompetech:USUAN2200002`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 30. [WARNING] Feral Angel Waltz - Kevin MacLeod (`incompetech:USUAN2100010`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 31. [WARNING] Burn The World Waltz - Kevin MacLeod (`incompetech:USUAN2100009`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 32. [WARNING] Waltz Primordial - Kevin MacLeod (`incompetech:USUAN2100008`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 33. [WARNING] Fantasia Fantasia - Kevin MacLeod (`incompetech:USUAN1800006`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 34. [WARNING] Metalmania - Kevin MacLeod (`incompetech:USUAN1700023`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 35. [WARNING] Surf Shimmy - Kevin MacLeod (`incompetech:USUAN1700018`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 36. [WARNING] Funin and Sunin - Kevin MacLeod (`incompetech:USUAN1700011`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 37. [WARNING] Motherlode - Kevin MacLeod (`incompetech:USUAN1500033`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 38. [WARNING] Aerosol of my Love - Kevin MacLeod (`incompetech:USUAN2000020`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 39. [WARNING] Glitter Blast - Kevin MacLeod (`incompetech:USUAN1900001`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 40. [WARNING] Werq - Kevin MacLeod (`incompetech:USUAN1800005`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 41. [WARNING] Android Sock Hop - Kevin MacLeod (`incompetech:USUAN1700060`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 42. [WARNING] Bummin on Tremelo - Kevin MacLeod (`incompetech:USUAN1700032`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 43. [WARNING] Basic Implosion - Kevin MacLeod (`incompetech:USUAN1600032`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 44. [WARNING] Pyro Flow - Kevin MacLeod (`incompetech:USUAN1500039`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 45. [WARNING] Life of Riley - Kevin MacLeod (`incompetech:USUAN1400054`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 46. [WARNING] Guts and Bourbon - Kevin MacLeod (`incompetech:USUAN1400032`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 47. [WARNING] The Britons - Kevin MacLeod (`incompetech:USUAN2600004`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 48. [WARNING] Sergio's Magic Dustbin - Kevin MacLeod (`incompetech:USUAN2300012`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 49. [WARNING] Adventures in Adventureland - Kevin MacLeod (`incompetech:USUAN2100029`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 50. [WARNING] Devonshire Waltz Allegretto - Kevin MacLeod (`incompetech:USUAN2100017`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 51. [WARNING] Devonshire Waltz Moderato - Kevin MacLeod (`incompetech:USUAN2100016`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 52. [WARNING] Devonshire Waltz Andante - Kevin MacLeod (`incompetech:USUAN2100015`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 53. [WARNING] A Very Brady Special - Kevin MacLeod (`incompetech:USUAN1900060`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 54. [WARNING] Royal Coupling - Kevin MacLeod (`incompetech:USUAN1900054`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 55. [WARNING] The Ice Giants - Kevin MacLeod (`incompetech:USUAN1900053`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 56. [WARNING] I Got a Stick Arr Bryan Teoh - Kevin MacLeod (`incompetech:USUAN2200004`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 57. [WARNING] I Got a Stick Feat James Gavins - Kevin MacLeod (`incompetech:USUAN2200003`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 58. [WARNING] Funky Boxstep - Kevin MacLeod (`incompetech:USUAN2100011`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 59. [WARNING] Celebration - Kevin MacLeod (`incompetech:USUAN1900023`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 60. [WARNING] Loopster - Kevin MacLeod (`incompetech:USUAN1800007`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 61. [WARNING] Shaving Mirror - Kevin MacLeod (`incompetech:USUAN1700029`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 62. [WARNING] Miami Viceroy - Kevin MacLeod (`incompetech:USUAN1700019`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 63. [WARNING] ZigZag - Kevin MacLeod (`incompetech:USUAN1600049`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 64. [WARNING] Chill Wave - Kevin MacLeod (`incompetech:USUAN1600048`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 65. [WARNING] Del Rio Bravo - Kevin MacLeod (`incompetech:USUAN1900031`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 66. [WARNING] Verano Sensual - Kevin MacLeod (`incompetech:USUAN1900020`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 67. [WARNING] Arroz Con Pollo - Kevin MacLeod (`incompetech:USUAN1800011`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 68. [WARNING] Wepa - Kevin MacLeod (`incompetech:USUAN1700020`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 69. [WARNING] BossaBossa - Kevin MacLeod (`incompetech:USUAN1600055`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 70. [WARNING] Casa Bossa Nova - Kevin MacLeod (`incompetech:USUAN1600012`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 71. [WARNING] Cuban Sandwich - Kevin MacLeod (`incompetech:USUAN1600005`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 72. [WARNING] Carnivale Intrigue - Kevin MacLeod (`incompetech:USUAN1500028`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`

### 73. [WARNING] Beachfront Celebration - Kevin MacLeod (`incompetech:USUAN1200022`)
- **Phân loại:** `missing_artwork` (incompetech)
- **Lý do:** Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)
- **Khuyến nghị xử lý:** Cung cấp URL ảnh bìa album hoặc thumbnail YouTube
- **Ngày kiểm tra:** `2026-11-23T16:32:42.141Z`


---
*Báo cáo được tạo tự động bởi `scripts/check-catalog-health.ts`.*
