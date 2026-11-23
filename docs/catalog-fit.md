# Thử danh mục tìm kiếm và phát nhạc

Chạy trước khi mời beta. Nhờ 3–5 người thuộc nhóm nghe dự kiến chuẩn bị mỗi người 5 bài họ muốn nghe, gồm tên bài và nghệ sĩ nếu biết. Chốt nhóm nghe và bản app dùng để thử trước buổi đầu. Người tham gia tự tìm từ ô tìm kiếm trên cùng bản app. Khi tìm thấy đúng bài, nhấn phát nếu có nút phát trong SW Music.

## Ghi kết quả

Tạo `data/raw/catalog-fit.csv` từ dòng tiêu đề dưới đây. Thư mục này nằm ngoài Git. Gán mã phiên ngẫu nhiên cho mỗi người và ghi một hàng cho mỗi bài được giao. Dùng mã phiên xuyên suốt năm bài cùng người. Chỉ ghi mã, ngày UTC, tên bài, nghệ sĩ và kết quả thử.

```csv
observed_date_utc,session_code,task_index,track_title,artist,match_found,in_app_started,external_only,provider,telemetry_eligible
```

- `match_found` là `true` khi tên bài và nghệ sĩ hoặc phiên bản khớp. `in_app_started` là `true` khi chính bài đó phát trong trình phát SW Music. Dùng `false` nếu trình phát báo lỗi hoặc bài chỉ có liên kết ngoài.
- `external_only` là `true` khi có liên kết đúng bài và kết quả không có nút phát trong SW Music. Nếu có nút phát nhưng lỗi, ghi `match_found=true`, `in_app_started=false`, `external_only=false`.
- `telemetry_eligible` dùng `true` hoặc `false` theo chính sách của bản ghi được chọn. Để trống khi không tìm thấy bài hoặc chưa xác minh được chính sách. Việc quan sát thao tác thử có thể thực hiện với tài khoản khách.
- Nếu buổi thử gián đoạn, giữ riêng các hàng đã quan sát và ghi số người hoàn tất năm bài. Báo cáo đi kèm phiên bản app và khoảng ngày thử. Hiện trạng là **chưa thu dữ liệu**.

## Đọc kết quả

- Dùng số nhiệm vụ hoàn thành làm mẫu số và nêu số người. Báo riêng lượt tìm đúng, lượt phát được trong SW Music, lượt chỉ có liên kết ngoài và lỗi khi thử phát. Ghi số lượt phát thuộc nguồn đo được để phát hiện chênh lệch giữa danh mục tìm thấy và danh mục có thể thu dữ liệu.
- Ngưỡng thử đề xuất là bình quân **3/5 bài đúng và phát được trong app** trên mỗi người hoàn thành đủ năm nhiệm vụ. Dưới ngưỡng này, xác định nhóm bài thường bị thiếu hoặc nguồn thường lỗi trước khi chọn phạm vi beta. Kết quả chỉ mô tả nhóm thử nhỏ. [Quy trình beta](beta-protocol.md)
