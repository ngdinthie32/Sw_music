# Spec sửa danh mục nhạc, ảnh bìa và lỗi phát YouTube

**Ngày rà soát** 21/11/2026 · **Phạm vi** Danh mục, nhập bài từ YouTube, player, hàng đợi và cấu hình local.

## 1. Hiện trạng đã kiểm tra

| Mức độ | Phát hiện | Bằng chứng |
| --- | --- | --- |
| P0 | **Something Just Like This** đang trỏ sang video ngoài âm nhạc. | `FM7Z-Xq8Drc` trong [`curatedTracks.ts`](../apps/web/src/data/curatedTracks.ts#L226) mở [Ages 1 - 100 Fight For $500,000 trên YouTube](https://www.youtube.com/watch?v=FM7Z-Xq8Drc). |
| P0 | Các mục **Tháng Năm**, **Nhạt**, **Lối Nhỏ** và **Hai Triệu Năm** đang trỏ sang bản thu khác. | [`curatedTracks.ts`](../apps/web/src/data/curatedTracks.ts#L55), [Tháng Năm → THE PLAYAH](https://www.youtube.com/watch?v=d44UTUSTYKU), [Nhạt → Xuân Thì](https://www.youtube.com/watch?v=UbhxtQybTFo), [Lối Nhỏ → Numb](https://www.youtube.com/watch?v=kXYiU_JCYtU), [Hai Triệu Năm → Human](https://www.youtube.com/watch?v=L3wKzyIN1yk). |
| P1 | Ảnh bìa sai theo ID video sai. Một số bìa album dùng ảnh MV, và danh sách **Planet Her** có bài từ **Scarlet**. Ảnh tải lỗi có thể để lại ô trống. | Hàm tạo dữ liệu trong [`curatedTracks.ts`](../apps/web/src/data/curatedTracks.ts#L11), album trong [`curatedAlbums.ts`](../apps/web/src/data/curatedAlbums.ts#L189), Hàng Khám phá trong [`DiscoveryView.tsx`](../apps/web/src/components/DiscoveryView.tsx#L83). [Sony Music xác nhận Paint The Town Red thuộc Scarlet](https://www.sonymusic.ca/press_release/doja-cat-releases-fourth-studio-album-scarlet). |
| P0 | Player hiện chạy YouTube với iframe ẩn. Một số lỗi khác nhau bị báo chung là chặn nhúng, khiến người dùng khó phân biệt bài bị hạn chế và player đang lỗi. | [`App.tsx`](../apps/web/src/App.tsx#L843) bật `audioOnly`. [`YouTubeEmbedPlayer.tsx`](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L465) xử lý lỗi, và [phần render](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L509) ẩn khung. |
| P0 | Có đường đi chọn sai bài đầu hoặc hiển thị hàng đợi khác với hàng thực sự đang phát. `playAt` có thể nhận nhầm bài khi hai ID trùng tiền tố. | [`YouTubeEmbedPlayer.tsx`](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L382) có nhánh chọn phần tử đầu nếu thiếu ID, [`App.tsx`](../apps/web/src/App.tsx#L483) đọc hàng đợi khác với iframe, và [callback chọn bài](../apps/web/src/App.tsx#L861) khớp tiền tố. |
| P1 | Khâu nhập chỉ xác thực hình thức ID hoặc URL, chấp nhận URL Shorts/live. Resolver oEmbed thiếu dữ liệu để duyệt nội dung và gom lỗi upstream về `404`. Gõ tên bài vào ô dán link dẫn đến `400`. | [`trackSources.ts`](../apps/web/src/player/trackSources.ts#L49), [`youtube.ts`](../packages/contracts/src/youtube.ts), [`app.ts`](../apps/api/src/app.ts#L125). |
| P1 | Ghép tệp local với mục YouTube bằng tên bài và nghệ sĩ chuẩn hóa có thể chọn nhầm khi có nhiều bản thu cùng tên. | [`App.tsx`](../apps/web/src/App.tsx#L203) lập chỉ mục và chọn bản thay thế. |

Kiểm thử hiện tại trả về **143 đạt, 3 bỏ qua**. Ba test bỏ qua thuộc nhóm PostgreSQL. Các bài kiểm thử nhúng dùng player mô phỏng. Lần rà này xác minh mã nguồn và các liên kết sai kể trên, chưa đo khả năng phát trực tiếp của toàn bộ danh mục. Trạng thái của từng video, bao gồm **Chạm Đáy Nỗi Đau** trong ảnh lỗi cũ, cần kiểm lại tại thời điểm triển khai.

## 2. Hành vi mặc định của ứng dụng

- **Player chính chỉ phát audio đã có quyền dùng trực tiếp.** Dùng các track mẫu có giấy phép đi kèm và tệp người dùng có quyền nghe. Cả hai đi qua player audio hiện tại, hỗ trợ tua, âm lượng và chuyển bài. Đối với nguồn được bổ sung, lưu căn cứ quyền phát và ghi công khi giấy phép yêu cầu.
- **Bản phát hành chính thức trên YouTube xuất hiện dưới dạng liên kết rõ nguồn** khi chưa có bản ghi audio trực tiếp. Mỗi mục có CTA **Mở trên YouTube**, có thể tìm kiếm và lưu nếu luồng thư viện hỗ trợ, nhưng đứng ngoài hàng đợi audio và nút **Phát tất cả**. Tên, ảnh và liên kết cùng trỏ đến một bản phát hành đã duyệt.
- **Nội dung có nhãn Official Audio hoặc Art Track trên YouTube vẫn là video YouTube.** Quyền nhúng và quyền phát tệp audio trực tiếp là hai quyền riêng. Giữ ứng dụng ở chế độ chỉ nghe bằng cách gỡ đường chạy iframe ẩn. Giữ điểm mở YouTube rõ ràng cho bài chỉ có trên YouTube. Một chế độ xem video chính thức có thể được đánh giá riêng nếu sau này có nhu cầu. [Định nghĩa Art Track](https://support.google.com/youtube/answer/6007071), [chính sách dành cho nhà phát triển YouTube](https://developers.google.com/youtube/terms/developer-policies#i.-additional-prohibitions), [yêu cầu trình phát nhúng](https://developers.google.com/youtube/terms/required-minimum-functionality).

| Dữ liệu đã duyệt | Hiển thị | Hành động chính | Hàng đợi audio |
| --- | --- | --- | --- |
| Có audio trực tiếp được phép phát | Bài hát và ảnh của bản thu | Phát | Có |
| Có Official Audio hoặc Art Track đúng bản thu trên YouTube | Bài hát, ảnh đúng nguồn và nhãn YouTube | Mở trên YouTube | Ngoài hàng đợi |
| Video giải trí, Shorts, phỏng vấn, teaser, nhầm nghệ sĩ hoặc nhầm bản thu | Chỉ xuất hiện trong nhật ký duyệt có lý do loại | Duyệt lại nếu thay nguồn | Ngoài hàng đợi |
| Nguồn chưa xác minh hoặc video đã mất quyền truy cập | Mục mới chờ duyệt. Mục đã lưu hiển thị trạng thái phù hợp nếu bản ghi gốc còn lưu | Kiểm tra nguồn khác | Ngoài hàng đợi cho đến khi có audio hợp lệ |

## 3. Quy tắc duyệt bản thu và ảnh

### Định danh và trạng thái

- `recording_id` xác định bản thu trong SW Music. Phiên bản studio, live, remix, karaoke và cover là các bản khác nhau. `source_id` xác định một biến thể nguồn và liên kết đến `recording_id`. Một biến thể YouTube có `video_id` đầy đủ, `channel_id`, URL chuẩn, nguồn chứng minh và `verified_at`. Biến thể audio trực tiếp có thông tin giấy phép và quyền phát. Khi ghép tệp local, chỉ tự chọn nếu có ánh xạ đúng bản thu. Nếu kết quả mơ hồ, để người dùng xác nhận bản thu trước khi gắn.
- Tách hai trục. `review_status` nhận `needs_review`, `approved`, `rejected`. `playback_mode` nhận `native_audio`, `link_only`, `unavailable`. Nếu sau này có chế độ xem YouTube riêng, thêm trạng thái `embed_candidate` cho nút xem và kiểm tra thực tế tại lúc phát.
- Mỗi lần thêm vào hàng đợi sinh một `queue_item_id` riêng. Một bài được thêm hai lần vẫn là hai mục riêng. Khi UI đọc tên bài, ảnh, thời lượng, CTA và trạng thái phát, dùng cùng `source_id` đã chọn. Trạng thái nguồn có thể thay đổi mà ID hàng đợi vẫn ổn định.

### Cổng xác minh YouTube

1. Nhận một video ID chính xác hoặc link YouTube hợp lệ. Từ chối hoặc chuyển sang danh sách chờ duyệt mọi Shorts/live và playlist chưa được kiểm tra. Ô nhập hiện tại phải ghi **Dán liên kết YouTube** và báo lỗi đúng loại nếu nhập tên bài. Tìm theo tên là tính năng riêng nếu sau này xây dựng.
2. Lấy `snippet`, `contentDetails` và `status` qua `videos.list`. Dùng `snippet.channelId`, `snippet.categoryId`, tiêu đề, ảnh, `contentDetails.duration` và `contentDetails.regionRestriction` làm bằng chứng hỗ trợ. Kiểm tra bản thu, nghệ sĩ và phiên bản với nguồn chính thức. Tên chứa `Official`, kênh nghệ sĩ, danh mục Music hoặc `licensedContent` riêng lẻ đều chưa đủ để duyệt. [Tham chiếu tài nguyên video](https://developers.google.com/youtube/v3/docs/videos), [YouTube Official Artist Channels](https://support.google.com/youtube/answer/7636475).
3. Chỉ duyệt `official_audio` và `art_track` cho danh mục Official Audio. Đối chiếu kênh hoặc nhà phân phối từ nguồn công khai và kiểm tra nội dung thuộc đúng bài. Xếp `rejected` nếu xác nhận là video ngoài âm nhạc, Short, teaser, clip hậu trường, reaction, quảng cáo, cover không thuộc bản thu hoặc MV nằm ngoài tiêu chí danh mục này. Nếu thiếu căn cứ, giữ `needs_review`. Video ngắn là tín hiệu cần kiểm tra thêm, vì một số bản audio chính thức cũng có thời lượng ngắn.
4. Duyệt toàn bộ danh mục đang xuất bản, bao gồm album, Khám phá, kết quả tìm kiếm nội bộ, Daily Mix, autoplay và mục lưu cũ. Cô lập ngay các ID sai đã xác nhận. Khi chưa có ID thay thế đúng loại nguồn, giữ mục chờ duyệt. Những ID mới phải qua cùng một cổng và được ghi lý do khi bị loại. Chỉ nhập playlist theo từng video đã duyệt, giữ thứ tự tương đối của các mục hợp lệ. Một YouTube Mix cá nhân hóa có thể thay đổi và không nên dùng làm hàng đợi của SW Music.
5. Dùng ảnh từ `snippet.thumbnails` của đúng video cho mục YouTube. Dùng ảnh phát hành có quyền hiển thị cho bìa album. Khi thiếu ảnh hoặc ảnh lỗi, hiện placeholder của ứng dụng với tên bài hoặc album. Dùng chung component ảnh cho Khám phá, PlayerBar và hàng đợi. Gỡ ảnh tự suy từ ID trên các đường đã chuyển sang nguồn dữ liệu mới. Không lấy ảnh của bản thay thế rồi giữ metadata và URL của bản gốc.

### Hợp đồng nhập và kiểm tra danh mục

- Nâng cấp `GET /api/youtube/resolve` hiện có. Giữ dạng đầu vào `id` hoặc `url` mà client đang dùng. Với ID hợp lệ, phản hồi gồm `videoId`, `reviewStatus`, `playbackMode`, `reason`, `verifiedAt` và `metadata` nếu có. Một video tồn tại nhưng chưa duyệt trả về `needs_review`. Kết quả metadata công khai chỉ được dùng để tạo ứng viên. Quyết định duyệt lấy từ dữ liệu đã được kiểm tra, độc lập với client.
- Dùng `400` cho đầu vào sai định dạng, `404` khi API trả thành công và ID không còn truy xuất được, `503` khi thiếu cấu hình, nhà cung cấp hết quota hoặc lỗi tạm thời. Phân biệt qua `reason`. Giữ mã `429` cho giới hạn lượt gọi của chính SW Music. Với danh mục đã duyệt, lỗi tạm thời đọc metadata dùng dữ liệu lưu còn hiệu lực.
- Lệnh audit đọc danh mục và xuất từng hàng gồm `recording_id`, `source_id`, `video_id`, `expected_title`, `provider_title`, `channel_id`, `review_status`, `reason`, `verified_at`. In số lượng nhóm ở cuối. Chạy audit không tự sửa danh mục hay tự duyệt ứng viên. Bước cập nhật danh mục cần nhập quyết định review riêng.

## 4. Xử lý bài lỗi và chuyển bài

Player audio chỉ tạo phiên phát cho `native_audio`. Khi một mục đã lưu chuyển thành `link_only`, cập nhật CTA của đúng mục. Khi audio bản địa gặp lỗi mạng tạm thời, giữ nguyên bài và cho phép thử lại. Nếu nghe liên tục được bật, có thể chuyển sang bài audio hợp lệ kế tiếp sau khi hết số lần thử, kèm thông báo. Chặn lặp khi cả lô đều lỗi, và cho phép người dùng chơi lại bằng thao tác rõ ràng.

| Tình huống | Hành vi áp dụng |
| --- | --- |
| Metadata thiếu hoặc upstream timeout | Mục mới chờ duyệt. Danh mục đã xác minh tiếp tục dùng bản lưu còn hiệu lực. Thông báo lỗi kết nối khi người dùng yêu cầu làm mới. |
| `status.embeddable=false` hoặc lỗi IFrame `101`/`150` | Giữ liên kết YouTube nếu video vẫn truy cập được. Nếu có audio trực tiếp đúng bản thu và được phép dùng, player có thể đưa ra lựa chọn đó. Giới hạn này do nguồn hoặc chủ sở hữu đặt, API key không thay đổi quyền nhúng. |
| Vùng thị trường bị hạn chế | Ẩn thao tác xem nhúng ở vùng bị hạn chế. Đọc cả `allowed` và `blocked` theo trường API trả về. Chỉ giữ liên kết ngoài với chú thích phù hợp khi chưa xác nhận khả năng xem tại vùng đó. |
| IFrame `100` | Đánh dấu video không khả dụng, kiểm tra lại metadata. Không tự gán là bị xóa nếu nguồn chỉ báo không truy cập được. |
| IFrame `153` | Kiểm tra định danh trang nhúng và cấu hình `Referer` của trang triển khai. Đây là lỗi nhận diện client của player. |
| IFrame `2` | Kiểm tra lại ID và tham số của biến thể đang chọn. Đưa bản ghi sai về hàng chờ duyệt. |
| IFrame `5` hoặc timeout khởi động | Báo lỗi phát, chưa gán lỗi quyền nhúng. Với chế độ nhúng riêng trong tương lai, cho thử lại một lần trên phiên đang hoạt động. |
| `onAutoplayBlocked` | Xin một lần bấm **Phát** nếu có chế độ xem nhúng. Giữ nguyên mục hiện tại và giữ thứ tự hàng đợi. |

Các mã IFrame trong bảng dùng để phân loại lỗi cũ, kiểm thử bằng mock và tham khảo nếu bổ sung chế độ xem riêng. `status.embeddable=true` chỉ là tín hiệu sàng lọc, vì quyền và môi trường phát vẫn có thể giới hạn tại thời điểm phát. Nếu thêm chế độ xem, dùng iframe chính thức hiển thị, đáp ứng kích thước và điều kiện hiển thị của YouTube, đồng thời giữ thao tác quay lại player audio. [Mã lỗi và sự kiện IFrame API](https://developers.google.com/youtube/iframe_api_reference#onError), [yêu cầu hiển thị](https://developers.google.com/youtube/terms/required-minimum-functionality).

### Một hàng đợi cho player và giao diện

- Dùng một nguồn trạng thái cho **Đang phát** và **Tiếp theo**. Đối với click thủ công, bài người dùng chọn phải là mục đầu tiên phiên phát dùng. Nếu nguồn đó chỉ có liên kết, mở liên kết qua CTA phù hợp và giữ phiên audio đang chạy.
- Chọn hoặc xóa bằng `queue_item_id`, kiểm tra `source_id` và video ID đầy đủ ở những thao tác liên quan YouTube. Đổi bài tạo `playback_session_id` mới để các callback đến muộn từ bài trước không ghi đè lỗi hay trạng thái bài hiện tại.
- Xây Daily Mix và đề xuất phát tiếp từ `approved + native_audio`. Bổ sung theo lô, tránh lặp trong cửa sổ bài vừa nghe khi còn ứng viên, làm rõ khi bắt đầu lặp một danh mục nhỏ. Nếu không còn nguồn hợp lệ hoặc hết số lần chuyển liên tiếp, dừng có thông báo. Hàng đợi tiến qua track thành công và giữ thứ tự các mục người dùng đã thêm. Danh mục hữu hạn có thể phát tiếp bằng cách lặp có kiểm soát.

## 5. Cấu hình `.env` trên máy local

**Hiện tại chưa cần thêm biến YouTube.** Resolver dùng oEmbed công khai, và mã hiện tại chưa đọc khóa YouTube Data API. Có thể chạy bằng cấu hình sẵn. Giữ API port `3001` nếu dùng proxy Vite mặc định. `WEB_ORIGIN` phải khớp URL frontend bạn dùng khi kiểm tra các luồng phụ thuộc origin. `http://localhost:5173` và `http://127.0.0.1:5173` là hai origin khác nhau. [Mẫu cấu hình hiện có](../.env.example), [proxy Vite](../apps/web/vite.config.ts), [cách API nạp `.env`](../apps/api/package.json).

**Sau khi triển khai bước P1**, làm các bước sau nếu muốn xác minh thêm bài YouTube bằng API:

1. Trong Google Cloud Console, chọn hoặc tạo project. Vào **APIs & Services → Library**, bật **YouTube Data API v3**. Vào **Credentials → Create credentials → API key**. Trong phần giới hạn API, chọn đúng YouTube Data API v3. Nếu chạy backend với IP ra ngoài cố định, có thể giới hạn khóa theo IP backend. [Xác thực YouTube Data API](https://developers.google.com/youtube/v3/guides/authentication), [cấu hình API key](https://docs.cloud.google.com/docs/authentication/api-keys).
2. Thêm vào `.env` ở thư mục gốc của SW Music. Điền khóa thật vào giá trị trống bên dưới. Giữ khóa phía API và chỉ thêm tên biến cùng giá trị mẫu vào `.env.example` trong lúc triển khai. Đừng đặt khóa trong biến `VITE_*`. Metadata công khai trong phạm vi này dùng API key.

   ```dotenv
   YOUTUBE_DATA_API_KEY=
   YOUTUBE_REGION_CODE=VN
   ```

3. Dừng tiến trình dev cũ và khởi động lại với `npm.cmd run dev`. Kiểm tra API local bằng `Invoke-RestMethod http://127.0.0.1:3001/api/health`. Endpoint này xác nhận tiến trình chạy. `/api/ready` kiểm tra DB và schema. Bước P1 cần có lệnh audit bằng một ID cụ thể và chỉ in trạng thái kiểm tra provider để xác nhận khóa.
4. Khi thiếu khóa, Khám phá vẫn dùng danh mục đã duyệt còn hiệu lực và phát audio được phép. Tính năng xác minh bài mới báo `missing_config` và giữ bài ở `needs_review`. `invalid_credentials`, `quota_exceeded`, `upstream_timeout` có thông báo khác nhau. Đặt hạn mức ở backend, gộp lượt đọc metadata theo lô tối đa 50 ID, tránh gọi theo từng ký tự. Cache theo video và vùng khi đánh giá khả năng phát. Làm mới hằng ngày khi hoạt động và làm mới hoặc xóa dữ liệu API theo thời hạn chính sách. Nhật ký chỉ ghi mã lỗi đã chuẩn hóa, không ghi API key hoặc URL upstream đầy đủ. [videos.list](https://developers.google.com/youtube/v3/docs/videos/list), [chi phí hạn mức](https://developers.google.com/youtube/v3/determine_quota_cost), [chính sách dữ liệu API](https://developers.google.com/youtube/terms/developer-policies#e.-handling-youtube-data-and-content).

## 6. Thứ tự triển khai

| Bước | Việc cần làm | Điều kiện chuyển bước |
| --- | --- | --- |
| **P0.1 · Dừng phát sai nội dung** | Cô lập các ID đã xác nhận sai trong `curatedTracks.ts`, rà các mục phụ thuộc trong `curatedAlbums.ts` và danh sách lưu. Chặn nội dung chưa duyệt ở các đường vào player, Daily Mix và autoplay. | Các mục sai xác nhận không còn bấm phát trong SW Music. Giữ đúng ID yêu thích và playlist đã lưu, chỉ thay trạng thái nguồn. |
| **P0.2 · Khôi phục player chỉ có audio** | Gỡ đường chạy iframe ẩn trong `App.tsx` và `YouTubeEmbedPlayer.tsx`. Chuyển YouTube sang CTA rõ nguồn. Dùng trạng thái hàng đợi audio thống nhất trong `apps/web/src/player/`. | Nhấn Play vào bài native phát đúng bản thu. Mở link YouTube không ngắt audio đang chạy. Không chọn nhầm bài đầu khi ID yêu cầu bị thiếu. |
| **P1.1 · Xác minh danh mục** | Thêm cấu hình server-only, resolver metadata và lệnh audit theo lô. Máy chủ chỉ gọi đích YouTube cố định qua HTTPS với timeout và phân loại lỗi. Bổ sung dữ liệu review có nguồn kiểm chứng. Rà mọi mục sẽ xuất bản. | Có báo cáo số mục duyệt, chờ duyệt và loại, cùng lý do từng mục. Có test cho thiếu khóa, lỗi provider, giới hạn vùng và nội dung ngoài nhạc. |
| **P1.2 · Sửa ảnh và Album** | Dùng chung cơ chế ảnh theo nguồn. Thay bìa album lấy từ MV bằng bìa đã xác minh hoặc placeholder. So sánh danh sách bài theo album phát hành. | Hai màn hình hiển thị cùng một nguồn có cùng ảnh. Ảnh lỗi có placeholder. **Paint The Town Red** nằm đúng album nếu giữ mục này. |
| **P2 · Daily Mix và phát tiếp** | Làm nguồn đề xuất từ audio đã duyệt, bổ sung theo lô, bảo toàn mục thêm tay, tránh lặp gần và giới hạn lỗi liên tiếp. | Mô phỏng tới cuối một lô, lô kế tiếp giữ thứ tự. Danh mục ít bài có vòng lặp có kiểm soát. Lô toàn lỗi kết thúc và có thông báo. |

### Kiểm thử trước khi chốt

- **Danh mục**. Đối chiếu toàn bộ mục chuẩn bị xuất bản với URL nguồn. Có bộ hồi quy cho năm mục trỏ sai đã nêu, album ghép sai bài, một Official Audio đúng, một kênh nghệ sĩ đăng phỏng vấn hoặc Shorts, và một mục thiếu thông tin. Kết quả chấp nhận là **0 sai ID hoặc lẫn nội dung ngoài nhạc** trong danh mục đã kiểm tra. Mọi mục chưa xác minh đứng ngoài danh mục xuất bản.
- **Player và hàng đợi**. Kiểm tra bấm đúng bài, hai video ID chung tiền tố, hai lượt xếp cùng một bài, kéo tua, lùi/tiến bài, thêm bài trong lúc phát, callback đến muộn, và hết lô phát tiếp. Kiểm tra một mục YouTube chỉ có liên kết không xâm nhập hàng đợi audio ở cả Khám phá, Daily Mix, thư viện và nhập link.
- **Mạng và lỗi**. Dùng mock kiểm tra `101`, `150`, `153`, `100`, `5`, timeout, quota và thiếu khóa. Thử tắt kết nối tới metadata YouTube trong khi phát audio cục bộ. Player vẫn hoạt động, UI báo đúng lỗi ở đúng vị trí. Log tuyệt đối không chứa khóa.
- **Nghiệm thu thủ công**. Trên desktop và mobile, chọn tối đa 20 mục đã duyệt gồm tất cả mẫu phân loại có trong đợt phát hành. Đối chiếu tên, nghệ sĩ, ảnh, liên kết và vị trí hàng đợi. Ghi riêng số lượt thử audio và trạng thái thực tế. Chỉ xác nhận quyền nhúng của từng video nếu đã thử bằng chế độ xem chính thức tại môi trường dự định sử dụng.
