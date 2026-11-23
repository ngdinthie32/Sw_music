# Provider Review: Streaming Audio Sources & Compliance

## Phạm vi phát hiện tại

Trình phát SW Music dùng 12 bản MP3 CC BY 4.0 có sẵn của Kevin MacLeod (phục vụ nghe offline/local) và tệp audio người dùng nhập vào Thư viện cá nhân. Các danh sách bài hát YouTube được nhúng hoặc liên kết ngoài để tra cứu và thưởng thức.

### Phân tầng Đo lường 3 cấp độ (3-Tier Measurement Framework)

1. **Tầng 1 — Database (`dw.catalog_tracks`):** Lưu trữ metadata bản ghi, nguồn gốc (`provider`) và chính sách đo lường (`analytics_allowed`).
2. **Tầng 2 — Emitter (`engine.ts` trong client):** Player engine kiểm tra cờ `analytics_allowed` trước khi kích hoạt gửi event. Các bài Incompetech mở rộng và YouTube giữ `analytics_allowed = false` để miễn trừ thu telemetry.
3. **Tầng 3 — Collector (`/api/telemetry/events`):** Endpoint server kiểm tra token HMAC, phiên đăng nhập, đồng ý thu thập (`consent`) và chỉ cho phép ghi nhận các bản ghi thuộc danh mục được duyệt.

## Danh mục đã thẩm định cho Phase 3

Danh mục lịch sử bên dưới ghi các nguồn từng được dùng cho thử nghiệm và báo cáo độ phủ. Quyền phát nội dung được kiểm tra theo giấy phép từng bản ghi và điều khoản truy cập của nền tảng. Telemetry là dữ liệu hành vi trong SW Music. Collector production nhận sự kiện của bài được duyệt trong `app.playable_tracks` khi cả bài và nhà cung cấp cho phép đo. Tài khoản `external` cần có đồng ý hiệu lực để sự kiện được gắn `real_beta`.

| Nguồn | Phát trong SW Music | Danh mục DB | Đo trong beta và lý do | Ngày đối chiếu |
| --- | --- | --- | --- | --- |
| Incompetech, bốn bản tự lưu trữ | Trình phát SW Music dùng tệp MP3 cùng origin | Có, theo ISRC | **Có.** Bốn bản CC BY 4.0 đã kiểm tra và ghi công từng bài. Collector đối chiếu chúng với danh mục đã duyệt. [Nguồn và checksum từng bản](../apps/web/public/music/incompetech/credits.txt) · [Giấy phép CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2026-11-18 |
| Incompetech, các bản liên kết trực tiếp trong demo | Trình phát SW Music tải từ máy chủ Incompetech | Không | **Tắt.** Các bài này nằm ngoài bốn ISRC trong danh mục đo production. [Hướng dẫn ghi công Incompetech](https://music.kevin.macleod.incompetech.com/music/royalty-free/faq.html) | 2026-11-18 |
| Jamendo | Trình phát SW Music dùng stream do API trả về | Có, qua importer và duyệt theo bài | **Tắt cho các bài mới nhập.** Importer chỉ bật quyền phát sau khi đối chiếu nguồn và giấy phép. Đánh giá riêng phạm vi telemetry trong chính sách quyền riêng tư trước khi đề xuất bật. [Điều khoản API Jamendo](https://devportal.jamendo.com/api_terms_of_use) | 2026-11-18 |
| Audius | Trình phát SW Music dùng API stream cho bài đã duyệt | Theo từng bài đã duyệt | **Chưa đưa vào nhóm đo beta.** Snapshot hiện tại chưa có bài Audius đủ điều kiện đo. Người đăng có thể hạn chế phát qua API, nên cần bằng chứng quyền phát và duyệt telemetry từng bài trước khi mở rộng. [Điều khoản Audius](https://audius.co/documents/TermsOfUse.pdf) · [Quyền phát qua API](https://help.audius.co/product/editing-your-release) | 2026-11-18 |
| YouTube và YouTube Music | Video trong khung YouTube chính thức, có liên kết mở tại nguồn | Ngoài danh mục audio đã duyệt | **Tắt.** Sự kiện từ khung YouTube không dùng cho KPI audio của SW Music. [Chính sách API YouTube](https://developers.google.com/youtube/terms/developer-policies) | 2026-11-18 |
| Apple Music | Mở liên kết từ kết quả tìm kiếm | Không có trong danh mục phát | **Tắt.** Kết quả chỉ dẫn sang Apple Music. Điều khoản dùng nội dung quảng bá của Apple có phạm vi riêng. [Tài liệu iTunes Search API](https://performance-partners.apple.com/search-api) | 2026-11-18 |
| File cá nhân | Trình phát SW Music đọc tệp trong trình duyệt | Lưu trong IndexedDB | **Tắt ở production.** Mã tệp có thể phục vụ kiểm thử nội bộ trong môi trường dev. Tệp nằm ngoài danh mục được collector production duyệt. [Hợp đồng sự kiện](event-contract.md) | 2026-11-18 |

Snapshot ngày 18/11/2026 ghi **4/174 bài hiển thị có thể đo (2,3%)**. Mẫu số gồm 144 bài phát trong app và 30 liên kết ngoài ở các kệ Khám phá cho khách. Kết quả tìm kiếm Apple Music và thư viện cá nhân nằm ngoài phạm vi snapshot. Danh mục hiện chưa đạt hai mốc đề xuất trong spec là 100 bài đo được và độ phủ 50%. Dùng bài thử tìm và phát để đánh giá mức phù hợp của danh mục trước khi mở beta. [Snapshot độ phủ](../reports/numbers.json) · [Cách chạy catalog-fit](catalog-fit.md)

## 1. Audius API

- **Attribution.** SW Music hiển thị liên kết nguồn cùng thông tin ghi công đã lưu cho bài đã duyệt.
- **Quota.** Kiểm tra hạn mức áp dụng cho gói API đang dùng. [Tài liệu API Audius](https://docs.audius.co/api/)
- **Stream-gated.** Quyền phát API có thể thay đổi theo bản ghi và cấu hình của người đăng. Danh mục phát loại bài bị giới hạn quyền. [Quyền phát qua API](https://help.audius.co/product/editing-your-release)

## 2. YouTube & YouTube Music

- Trình phát audio dùng các nguồn đã có quyền phát trực tiếp. Bài từng lưu từ YouTube có thể dùng tệp người nghe nhập vào Thư viện khi tên bài và nghệ sĩ khớp. Các liên kết cũ vẫn có trong mục Danh sách đã lưu để tra cứu.
- Chính sách YouTube hạn chế việc tách âm thanh từ video. Quyền nhúng của từng video do chủ sở hữu quản lý. [Chính sách API YouTube](https://developers.google.com/youtube/terms/developer-policies#i.-additional-prohibitions) · [Mã lỗi nhúng](https://developers.google.com/youtube/iframe_api_reference#onError)

## 3. Jamendo API

The importer uses the project's registered Client ID to discover a bounded set of tracks by genre. It accepts CC BY and CC BY-SA versions 3.0 and 4.0, plus CC0 1.0 when the track supplies that license. Each card shows title, artist, Jamendo attribution and a link to the source and license. Playback resolves the current stream and checks the current license against the stored review. The importer stores metadata only and leaves app telemetry off for newly imported Jamendo tracks. [Tracks documentation](https://developer.jamendo.com/v3.0/tracks) · [Jamendo API terms](https://devportal.jamendo.com/api_terms_of_use)

The API terms describe non-commercial use and require contacting Jamendo for commercial use. Keep the Client ID on the server. An import can preserve fewer tracks than the requested maximum because licenses and genre results can change. [Jamendo API terms](https://devportal.jamendo.com/api_terms_of_use)

## 4. Incompetech by Kevin MacLeod

- Four recordings by Kevin MacLeod are served from SW Music. Each audio file preserves the original bytes, uses its ISRC as the filename and has a source URL and checksum. Incompetech supplies a track-specific CC BY 4.0 notice. The license permits redistribution with attribution, a license reference and disclosure of modifications. [Track credits and checksums](../apps/web/public/music/incompetech/credits.txt) · [Official catalog](https://incompetech.com/music/royalty-free/music.html) · [Incompetech credit guidance](https://www.incompetech.com/music/royalty-free/faq.html) · [CC BY 4.0 legal code](https://creativecommons.org/licenses/by/4.0/legalcode)
- Migration `014` registers these four ISRCs in the approved catalog. The player checks availability before starting playback. The collector accepts events from approved recordings after it verifies the account and active consent.
- Existing catalog tracks outside this group use direct Incompetech links in the demo and have analytics disabled. Those links consume the artist's hosting bandwidth. The bundled recordings are the subset served from SW Music for production playback.
