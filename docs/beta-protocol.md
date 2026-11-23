# Đợt beta SW Music

## Chuẩn bị

- Dùng bản HTTPS và database riêng. Chạy migration trên PostgreSQL thử, đặt `TEST_DATABASE_URL` cho database này và chạy `npm run test:integration`. Trên bản HTTPS thử, kiểm tra lại thao tác rút đồng ý và xóa raw/fact từ giao diện trước khi mở beta.
- Mời khoảng 10–30 người ngoài nhóm phát triển. Tài khoản mới có lớp `unclassified`. Người quản trị xác nhận và gắn lớp `external` cho người tham gia, `internal` cho tài khoản dùng thử của chủ dự án.
- Người tham gia tự bật đo lường trong Cài đặt theo chính sách `telemetry-v1`. Ghi ngày mời và ngày bắt đầu quan sát theo UTC, theo dõi ngày rút lui. Người quản trị giữ danh sách tuyển người tách khỏi dữ liệu phân tích.
- Cho 3–5 người tìm thử mỗi người 5 bài họ muốn nghe. Ghi số bài tìm thấy, số bài phát được trong app và số liên kết mở tại nguồn. Dùng kết quả này quyết định phạm vi danh mục cho beta. [Kịch bản và mẫu ghi catalog-fit](catalog-fit.md) · [Quyết định đo lường theo nguồn](provider-review.md)

## Quan sát trong bốn tuần

- Theo dõi lỗi khởi phát, TTFA, skip và completion của bài được phép đo. Tách `real_beta`, `internal_dogfood` và dữ liệu mô phỏng trong mọi truy vấn.
- Báo cáo số người đủ thời gian quan sát, số lượt phát, cỡ mẫu và khoảng tin cậy theo từng chỉ số. Ghi các lỗi đã sửa và thời điểm triển khai để đọc biểu đồ trước và sau.
- Với người có đủ 14 ngày quan sát từ lượt nghe hợp lệ đầu tiên, đo quay lại trong cửa sổ từ ngày 1 đến trước ngày 14 và phân phối số ngày hoạt động trong 14 ngày đầu. Loại ngày đầu khỏi định nghĩa quay lại.
- Dùng W1 với cửa sổ từ ngày 7 đến trước ngày 14 khi có đủ quan sát, ghi rõ cohort theo lượt nghe đầu được quan sát. Số người ít và số cohort ít cần trình bày cùng kết quả.
- Dùng dữ liệu dump công khai có timestamp cho bài cohort và phân khúc quy mô lớn. Gắn nhãn nguồn cùng các giới hạn về washout và left-censoring.

## Dừng, rút lui và kết thúc

- Người tham gia có thể tắt đo lường hoặc xóa dữ liệu trong Tài khoản. Kiểm tra quyền này trước khi nhận người tham gia.
- Nếu phát hiện sai nguồn dữ liệu, sai lớp tài khoản hoặc lỗi đồng ý, tạm dừng collector và đánh dấu khoảng dữ liệu cần xem xét trước khi công bố kết quả.
- Khi kết thúc, chạy reducer, đối soát raw/fact, dựng báo cáo và ghi bản mã nguồn tương ứng. Kiểm tra lại các yêu cầu xóa trước khi chia sẻ bảng tổng hợp.
- Vận hành retention 60 ngày cho raw đã đối soát và 180 ngày cho fact. Lệnh dọn hiện cần người vận hành hoặc scheduler gọi. Xóa dữ liệu theo tài khoản có hiệu lực ngay khi giao dịch hoàn tất.
- Bài thực nghiệm mô phỏng cần công bố seed, đơn vị ngẫu nhiên hóa, hiệu ứng cài sẵn, đối chứng âm, power dự kiến và khoảng tin cậy ước lượng. Kết quả beta trước và sau một bản sửa chỉ hỗ trợ mô tả.
