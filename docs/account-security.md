# Bảo mật tài khoản SW Music

Các biện pháp dưới đây áp dụng cho đăng ký, đăng nhập, quản lý tài khoản và danh sách yêu thích. Tài khoản người nghe không cấp quyền quản trị hay quyền truy cập dữ liệu telemetry.

| Điểm yếu cần ngăn | Cách xử lý trong SW Music | Tiêu chí kiểm tra |
| --- | --- | --- |
| Lộ mật khẩu từ cơ sở dữ liệu | Lưu kết quả Argon2id cùng salt ngẫu nhiên. Yêu cầu mật khẩu 15–128 ký tự. | Đăng nhập xác thực bằng hash. API trả về ID, email và tên hiển thị của tài khoản đang sử dụng. |
| Dò mật khẩu qua nhiều lần thử | Giới hạn yêu cầu theo IP và số lần đăng nhập theo email chuẩn hóa. Cả email chưa tồn tại và mật khẩu sai đều nhận cùng thông báo đăng nhập. | Số lần thử vượt ngưỡng trả về `429`. Hai trường hợp đăng nhập sai trả về cùng `401`. |
| Phiên tiếp tục dùng được sau khi đăng xuất hoặc đổi mật khẩu | Cookie `HttpOnly`, `SameSite=Strict` và `Secure` khi chạy production. Máy chủ lưu hash token, kiểm tra hạn phiên và thu hồi phiên khi đăng xuất hoặc đổi mật khẩu. | Cookie cũ mất hiệu lực. Sau khi đổi mật khẩu, thiết bị hiện tại nhận một phiên mới. |
| Trang khác gửi thao tác thay mặt người dùng (CSRF) | Kiểm tra `Origin` và Fetch Metadata cho yêu cầu ghi. Phản hồi tài khoản dùng `Cache-Control: no-store`. | Yêu cầu ghi từ origin ngoài cấu hình bị từ chối với `403`. |
| Tài khoản này truy cập bài yêu thích của tài khoản khác | Truy vấn dùng ID lấy từ phiên phía máy chủ. PostgreSQL ràng buộc khóa theo tài khoản và mã bài. | Mỗi tài khoản chỉ thấy danh sách của mình. Nhập lại cùng bài không tạo bản sao. |
| Danh sách yêu thích tăng không giới hạn | PostgreSQL giới hạn 1.000 bài mỗi tài khoản sau khi loại bản trùng. Các lượt lưu và nhập đồng thời của cùng tài khoản dùng chung khóa. | Thêm bài mới khi đầy trả `409`. Lưu lại bài đã có trả `204`. |
| Metadata do client tự khai được dùng làm nguồn phát | API yêu thích chỉ giữ metadata đã kiểm tra. Trình phát đối chiếu danh mục đã duyệt hoặc danh sách Incompetech tích hợp trước khi phát. | URL phát và cờ analytics trong dữ liệu gửi lên không được dùng làm quyền phát. |

Tham chiếu [lưu mật khẩu OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [quản lý phiên OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) và [chống CSRF OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Phạm vi triển khai

- Production cần HTTPS và `WEB_ORIGIN` bằng origin chính thức của frontend. Giới hạn thử đăng nhập hiện lưu theo tiến trình. Khi chạy nhiều instance, cần một bộ đếm dùng chung để áp dụng ngưỡng trên toàn hệ thống.
- Luồng hiện tại chưa xác minh quyền sở hữu email và chưa có khôi phục mật khẩu hay MFA. Đăng ký trùng email có phản hồi riêng. Cần hoàn thiện xác minh email và thiết kế phản hồi đăng ký trước khi mở đăng ký công khai.
- Vai trò PostgreSQL trong Docker Compose dành cho local. Cần dùng thông tin kết nối riêng cho môi trường triển khai và giữ bộ lưu trữ tài khoản ngoài quyền truy cập trực tiếp của client.

## Đồng ý đo lường và quyền đọc

- Đăng ký tạo tài khoản ở trạng thái `unclassified`. Người vận hành phân loại trước khi mời vào đợt đo lường. Trong production, chỉ tài khoản `external` đã đồng ý với phiên bản chính sách hiện tại mới tạo dữ liệu `real_beta`. Tài khoản `internal` và `test` thuộc nhóm `internal_dogfood`. Máy chủ còn kiểm tra quyền đo lường của bài hát theo danh mục được duyệt.
- Bật/tắt đo lường trong Cài đặt. Thao tác tắt thu hồi quyền ghi tiếp và bỏ hàng đợi gửi trên trình duyệt. Nút xóa dữ liệu đo lường ở Tài khoản đồng thời thu hồi đồng ý và xóa raw event cùng fact đã tổng hợp mà hệ thống liên kết được với tài khoản.
- Collector dùng `TELEMETRY_HMAC_KEY` (32 byte mã hóa hex) để tạo mã phân tích theo tài khoản. Lưu khóa ở máy chủ. Khi đổi khóa, đặt giá trị `TELEMETRY_HMAC_KEY_VERSION` mới. Mỗi phiên bản cũ vẫn có bảng ánh xạ riêng phục vụ xóa, vì vậy không dùng chung một phiên bản với hai khóa.
- Analytics Studio trong production yêu cầu cookie phiên hợp lệ của ID có trong `ANALYTICS_ADMIN_ACCOUNT_IDS`. Đặt `TRUSTED_PROXY_CIDRS` bằng địa chỉ hoặc dải proxy thực sự chuyển tiếp yêu cầu đến API khi triển khai qua proxy. Chế độ thu thập thử nghiệm `TELEMETRY_DEV_ENABLED=true` chỉ dành cho loopback ngoài production.
- Migration 010 cách ly dấu vết beta cũ. Chạy `npm run data:prune:telemetry` với `DATABASE_URL` được cung cấp rõ ràng để xem trước phạm vi dọn. Thêm `-- --apply` để thực hiện. Quy tắc giữ raw 60 ngày với lượt phát đã reduce và giữ fact 180 ngày. Lệnh chừa lại raw chưa reduce, nên cần vận hành reducer và lịch chạy lệnh dọn nếu muốn chính sách được thực thi định kỳ.
