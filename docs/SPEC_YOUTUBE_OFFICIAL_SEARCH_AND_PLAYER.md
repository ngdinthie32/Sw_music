# Spec tìm và phát nhạc chính thức từ YouTube trong SW Music

**Ngày** 21/11/2026 · **Trạng thái** Đề xuất triển khai · **Thị trường mặc định** Việt Nam

## 1. Mục tiêu và phạm vi

Dùng thanh Search hiện có để tìm bản phát hành chính thức theo tên bài, nghệ sĩ hoặc link YouTube. Cho phát trong SW Music khi nguồn cho phép. Ưu tiên **Official Audio** và **Art Track**. Hai loại này vẫn là tài nguyên video trên YouTube.

Mục tiêu bao phủ là **tìm được nhiều bản phát hành chính thức công khai, có thể kiểm chứng và khả dụng tại thị trường mục tiêu**. YouTube Data API v3 trả kết quả theo truy vấn và hạn mức, không có danh sách toàn bộ bản ghi chính thức hay trường xác nhận mọi video đều là nhạc chính chủ. Quyền nhúng và khả năng phát còn phụ thuộc từng video. Đo riêng khả năng tìm đúng bài và khả năng phát trong app. [YouTube Search API](https://developers.google.com/youtube/data/reference/rest/v3/search/list), [YouTube Help về Art Track](https://support.google.com/youtube/answer/6007071).

| Nguồn của đúng bản thu | Nút trên kết quả | Trải nghiệm phát |
| --- | --- | --- |
| Tệp cá nhân hoặc audio được cấp quyền phát trực tiếp | **Phát audio** | Phát qua player audio của SW Music. |
| Official Audio hoặc Art Track đã xác minh, đủ điều kiện nhúng | **Phát qua YouTube** | Phát trong SW Music bằng trình phát YouTube chính thức, hiển thị đầy đủ. Với Art Track, nội dung video thường là ảnh bìa. |
| Bản chính thức còn xem được trên YouTube nhưng chặn nhúng | **Mở trên YouTube** | Mở video gốc khi người dùng bấm. Nếu có audio trực tiếp được phép, ưu tiên nút **Phát audio**. |
| Bản đã lưu nhưng hiện không khả dụng | **Nguồn không khả dụng** | Giữ mục đã lưu và báo trạng thái nguồn. |
| Chưa xác minh đúng bản thu hoặc là nội dung ngoài âm nhạc | Chờ duyệt hoặc loại | Đứng ngoài kết quả nhạc chính thức và hàng đợi. |

Spec này bổ sung chế độ **Phát qua YouTube** từ [spec sửa danh mục và nguồn phát](SPEC_YOUTUBE_MUSIC_SOURCE_RELIABILITY.md). Tái sử dụng quy tắc duyệt và định danh bản thu của spec đó. Chế độ chỉ nghe tiếp tục dùng nguồn audio trực tiếp có quyền phát. Trình phát nhúng YouTube phải hiển thị. [Chính sách nhà phát triển YouTube](https://developers.google.com/youtube/terms/developer-policies#i.-additional-prohibitions).

## 2. Luồng tìm kiếm trên giao diện

1. **Khi gõ**, thanh Search hiện gợi ý từ thư viện cá nhân và danh mục đã duyệt. Tìm được tên có dấu và không dấu, ví dụ `Tháng Năm SOOBIN` và `thang nam soobin`. Giữ nguyên cách viết gốc khi hiển thị. Dữ liệu gõ theo từng ký tự xử lý local hoặc qua tìm kiếm nội bộ, không gọi YouTube ở mỗi phím.
2. **Khi bấm Enter**, tìm theo tên bài và nghệ sĩ. Mở danh sách kết quả ngay dưới thanh tìm kiếm hoặc trong vùng nội dung đang dùng. Giữ một ô nhập duy nhất. Tách rõ **Trong thư viện** và **Nhạc chính thức từ YouTube**, có ghi nguồn đúng quy định. Nếu không có mục đã xác minh, hiện **Chưa tìm được bản chính thức đã xác minh** và cho kiểm tra bằng link chính thức.
3. **Khi dán link**, dùng bộ phân tích URL hiện có để xác định video ID. Dùng `videos.list` kiểm tra đúng ID, giảm chi phí và tránh chọn nhầm từ kết quả gần tên. Link trỏ đến video đã duyệt dùng đúng mục đó. Link chưa duyệt có thể được gửi xác minh. Nếu là Shorts/live hoặc là playlist chưa duyệt, phản hồi rõ loại nguồn và yêu cầu hoặc cho chọn từng video. [Hợp đồng URL hiện có](../packages/contracts/src/youtube.ts).
4. **Mỗi hàng kết quả** có tên, nghệ sĩ, ảnh, thời lượng nếu được biết, nhãn nguồn và nút phát riêng. Ảnh tải lỗi có placeholder với tên bài. Nếu bổ sung thao tác phát bằng bấm ảnh YouTube, ảnh đó cần đạt tối thiểu **120 × 70 px**. Nút **Thêm vào hàng đợi** chỉ xuất hiện khi nguồn phù hợp với chế độ phát. Khi mở hoặc đóng kết quả, giữ nguyên phiên phát hiện tại. [Yêu cầu trình phát nhúng của YouTube](https://developers.google.com/youtube/terms/required-minimum-functionality).
5. **Khi dùng “Xem thêm”**, lần tải tiếp chỉ chạy theo thao tác người dùng, có trạng thái đang tải và giới hạn. Phân biệt kết quả rỗng với lỗi cấu hình, hết quota hoặc YouTube tạm không phản hồi. Kết quả thư viện và danh mục đã duyệt còn hiệu lực vẫn dùng được trong các tình huống này.

## 3. Thiết kế nguồn tìm kiếm và duyệt Official Audio

### 3.1. Các lớp tìm kiếm

| Lớp | Nguồn | Khi chạy |
| --- | --- | --- |
| Thư viện | Bản thu local và audio có giấy phép | Mỗi lần nhập hoặc gửi truy vấn. |
| Danh mục đã duyệt | ID nguồn YouTube đã xác minh và còn hiệu lực | Mỗi lần nhập hoặc gửi truy vấn. |
| Tìm ứng viên YouTube theo yêu cầu | `search.list` với `part=snippet`, `type=video`, `q`, `regionCode=VN`, `maxResults=25`. Có thể lọc danh mục Music để tăng độ chính xác, với chi phí bỏ sót video phân loại khác. | Khi người dùng gửi truy vấn mà chưa có kết quả phù hợp hoặc bấm **Tìm thêm trên YouTube**. |
| Đối chiếu ứng viên theo ID | `videos.list` với `part=snippet,contentDetails,status`, tối đa 50 ID mỗi lô. Đọc đúng ID, kênh, thời lượng, trạng thái, ảnh và phạm vi địa lý. | Sau khi tìm ứng viên, nhập link hoặc làm mới bản ghi. |

- Lớp tìm ứng viên là đầu vào duyệt cho danh mục âm nhạc của SW Music. Kết quả chưa xác minh không đi vào danh sách có nút phát. Một ứng viên mới chỉ được nâng lên `approved` nếu khớp ánh xạ bản phát hành đã xác minh hoặc được kiểm tra và duyệt. Dùng tiêu đề và ảnh gốc khi hiển thị nội dung lấy từ API. Phần dữ liệu do SW Music tự duyệt có nhãn riêng. [Chính sách về kết quả tìm kiếm và nhận diện nguồn](https://developers.google.com/youtube/terms/developer-policies#f.-user-experience).
- Chưa đặt `videoEmbeddable=true` cho tìm kiếm mặc định vì cần tìm được cả bản chính thức chỉ mở trên YouTube. Tách khả năng phát nhúng sau bước `videos.list`. Nếu bổ sung tìm kiếm giới hạn phát trong app, có thể áp dụng bộ lọc này cho truy vấn riêng. Kết quả có `status.embeddable=true` vẫn cần xử lý lỗi runtime. [Tham số `videoEmbeddable`](https://developers.google.com/youtube/data/reference/rest/v3/search/list#videoEmbeddable), [trạng thái tài nguyên video](https://developers.google.com/youtube/data/reference/rest/v3/videos).
- Để mở rộng hàng trăm bài theo nghệ sĩ hoặc hãng đĩa, duyệt danh sách Art Track hoặc playlist album chính thức theo từng mục. Dùng `playlistItems.list` lấy ID, sau đó xác minh qua `videos.list` cho cả lô. Bản phát hành chỉ được ghi là đã duyệt sau khi qua quy tắc bên dưới. Giữ thứ tự nguồn nếu hiện một playlist đã xác minh, loại những mục không hợp lệ và giữ thứ tự tương đối của mục còn lại. [YouTube PlaylistItems API](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list).

### 3.2. Quy tắc nhận diện bản chính thức

- So khớp tên bài, nghệ sĩ, phiên bản và phát hành. Căn cứ duyệt có thể là kênh nghệ sĩ, hãng đĩa, nhà phân phối hoặc Art Track có nguồn phát hành đối chiếu được. Lưu `video_id`, `channel_id`, `verified_at`, `source_kind` và liên kết bằng chứng. Dùng ISRC để hỗ trợ nối bản thu khi có ở nguồn đáng tin cậy.
- Chỉ đưa `official_audio` và `art_track` vào phạm vi phát hành đầu tiên. Từ chối video giải trí, phỏng vấn, hậu trường, Short, teaser, reaction, fan upload, karaoke, cover và bản remix/live chưa được yêu cầu. Kênh chính thức có thể đăng nội dung ngoài nhạc. Các dấu hiệu `Official`, `- Topic`, danh mục Music và thời lượng chỉ hỗ trợ duyệt. Thời lượng ngắn có thể thuộc bản nhạc hợp lệ.
- Phân biệt `recording_id` của bản thu với `source_id` của mỗi bản phát hành hoặc nguồn. Gộp bản trùng theo dữ liệu đã xác minh. Khi có hai bản cùng tên và nghệ sĩ nhưng khác phiên bản, hiển thị tên phiên bản để người dùng tự chọn. Danh mục chọn nguồn đã xác minh theo khả năng phát, tránh ghép audio của bản khác để lấp một video bị chặn.
- Mỗi nguồn lưu `review_status` (`needs_review`, `approved`, `rejected`) và `playback_mode` (`native_audio`, `embed_candidate`, `link_only`, `unavailable`). Khi một video bị chặn sau ngày duyệt, giữ kết quả duyệt bản thu và cập nhật đúng nguồn phát. Mục lưu và playlist giữ cùng `recording_id`.

### 3.3. Hợp đồng API nội bộ

- Dùng lại `GET /api/youtube/resolve` cho link hoặc ID. Thêm `GET /api/youtube/search?q=...&cursor=...` cho tìm theo bài hoặc nghệ sĩ. `q` chuẩn hóa khoảng trắng, dài 1–120 ký tự sau khi chuẩn hóa để hỗ trợ cả nghệ sĩ có tên một chữ. Trình duyệt hủy request cũ và đối chiếu mã yêu cầu để kết quả đến muộn không thay truy vấn mới hơn.
- Kết quả tìm trả `items`, `nextCursor`, `providerStatus`. Mỗi mục có `recordingId`, `sourceId`, `videoId`, `provider`, `title`, `artist`, `channelTitle`, `thumbnail`, `durationSeconds`, `reviewStatus`, `playbackMode` và `reason` khi cần. Các trường riêng của YouTube chỉ có ở kết quả nguồn YouTube. `nextCursor` do backend quản lý, gắn với truy vấn và vùng. Trả `400` đầu vào sai, `429` chạm giới hạn nội bộ, và trạng thái phân biệt `missing_config`, `quota_exceeded`, `upstream_timeout`. Khi trả dữ liệu lưu, kèm trạng thái provider để UI thông báo chính xác.
- Backend chỉ gọi API YouTube qua HTTPS đến hostname dùng cho dịch vụ chính thức, với timeout, giới hạn lượt gọi và che thông tin xác thực khỏi log. Xác minh lại ID, trạng thái, vùng và nguồn đã duyệt trước khi cho client nhúng. Khóa API giữ ở server. Dữ liệu công khai lấy qua API cần được làm mới hoặc xóa trong tối đa 30 ngày, gồm kết quả truy vấn và metadata đã qua xác minh. [Chính sách xử lý dữ liệu API](https://developers.google.com/youtube/terms/developer-policies#e.-handling-youtube-data-and-content).

## 4. Player, lỗi phát và hàng đợi

### 4.1. Điều khiển phát

- Bấm **Phát qua YouTube** đưa đúng video ID vào một cửa sổ phát nằm trong SW Music. Trên desktop dùng panel đủ kích thước, trên mobile mở trang đang phát hoặc sheet đủ kích thước. IFrame chính thức có viewport tối thiểu **200 × 200 px** và giữ toàn bộ điều khiển, ghi nguồn, liên kết và quảng cáo của YouTube. Không che điều khiển hoặc đặt iframe ở hậu cảnh. Khi panel đóng hoặc người dùng chuyển tab, dừng chế độ YouTube. Mini-player chỉ điều khiển nguồn audio trực tiếp. [Yêu cầu trình phát nhúng của YouTube](https://developers.google.com/youtube/terms/required-minimum-functionality).
- Tra `status.madeForKids` trước khi nhúng và tắt tracking của player với video thuộc diện này. Nếu chưa xác minh được trạng thái hoặc bản đầu chưa hỗ trợ chế độ tắt tracking, dùng **Mở trên YouTube** cho video liên quan. Dùng các phép thử nội bộ để đo khả năng phát, không suy diễn số lượt xem hoặc hành vi YouTube từ phép thử của SW Music. [Chính sách xử lý dữ liệu API](https://developers.google.com/youtube/terms/developer-policies#e.-handling-youtube-data-and-content).
- Khi mở một phiên phát mới, tạm dừng phiên phát trước để tránh hai nguồn phát đồng thời. Đợi trạng thái `PLAYING` để hiện **Đang phát**. Tách **Đang tải**, **Tạm dừng**, **Nhấn để phát tiếp** và lỗi. Bỏ callback đến muộn của phiên cũ. Lần đầu phát YouTube do người dùng bấm. Phát tiếp chỉ chạy sau khi người dùng bật và khi player vẫn hiển thị, trong đó hơn một nửa khung còn nhìn thấy. Giữ một trình phát YouTube tự động hoạt động tại một thời điểm. [Sự kiện IFrame API](https://developers.google.com/youtube/iframe_api_reference#Events), [quy định autoplay](https://developers.google.com/youtube/terms/required-minimum-functionality).

| Tình huống | Hành vi |
| --- | --- |
| Không cho nhúng từ metadata hoặc IFrame `101`/`150` | Đưa đúng nguồn về `link_only` nếu còn mở được tại YouTube. Hiển thị **Mở trên YouTube**. Nguồn audio trực tiếp đúng bản thu, nếu có, vẫn được chọn. |
| IFrame `100` hoặc vùng không khả dụng đã xác nhận | Bỏ thao tác phát của nguồn đó và giữ thông tin bài đã lưu. |
| IFrame `153` | Báo lỗi nhận diện trang và kiểm tra cấu hình origin/Referer. Giữ bài trong danh sách duyệt. |
| IFrame `5` hoặc timeout tải | Hiện **Thử lại** cho lỗi tạm thời. Giới hạn một lần thử lại theo phiên và giữ nguyên nguồn nếu chưa xác nhận hạn chế. |
| Trình duyệt chặn autoplay | Giữ đúng vị trí và hiện **Nhấn để phát tiếp**. |

### 4.2. Hàng đợi theo chế độ phát

- Phát audio liên tục chỉ dùng `approved + native_audio`. Hàng đợi YouTube dùng `approved + embed_candidate` với panel còn hiển thị. Bài `link_only` nằm trong kết quả hoặc thư viện, mở bằng thao tác rõ ràng. Khi mở liên kết, hàng đợi đang chạy giữ nguyên.
- Dùng `queue_item_id` cho từng lượt xếp, `source_id` cho biến thể và `playback_session_id` để định danh phiên player. Theo dõi **Đang phát** và **Tiếp theo** từ cùng trạng thái. Hai lượt xếp cùng bài vẫn có vị trí khác nhau. Bài được bấm là nguồn phát đầu tiên, kể cả khi đã có một danh sách gợi ý.
- Nếu nguồn trong hàng YouTube vừa bị chặn, hiện trạng thái tại mục đó. Khi người dùng đã bật phát tiếp, chọn mục phát được tiếp theo trong hàng đang xem. Không chuyển tab tự động. Nếu nhiều mục liên tiếp lỗi hoặc hết mục đã duyệt, dừng và báo rõ. Daily Mix bổ sung bài từ kho đã duyệt theo chế độ tương ứng, giữ bài người dùng tự thêm ở đúng thứ tự.

## 5. `.env`, hạn mức và kế hoạch tăng độ phủ

Sau khi thêm Data API, bật **YouTube Data API v3** trong Google Cloud Console, tạo một API key được giới hạn cho API này và điền vào `.env` ở gốc repo. Khởi động lại bằng `npm.cmd run dev`. Chỉ đưa tên biến và ví dụ trống vào `.env.example`. Khóa dùng để tra cứu metadata, không cấp quyền phát. [Xác thực YouTube Data API](https://developers.google.com/youtube/data/guides/authentication), [thiết lập API key](https://docs.cloud.google.com/docs/authentication/api-keys), [mẫu biến môi trường SW Music](../.env.example).

```dotenv
YOUTUBE_DATA_API_KEY=
YOUTUBE_REGION_CODE=VN
```

- `VN` phục vụ tìm kiếm theo thị trường và kiểm tra metadata vùng. Khi người dùng ở khu vực khác, dùng thị trường do họ chọn nếu tính năng đã hỗ trợ, và xử lý kết quả phát thực tế từ YouTube. Nếu thiếu khóa, giữ tìm kiếm thư viện và danh mục đã duyệt còn hiệu lực. Báo **Tìm thêm trên YouTube chưa được cấu hình** ở đúng nút.
- Theo tài liệu tại ngày viết, mặc định YouTube cấp **100 lượt `search.list` mỗi ngày**. Trang tiếp theo cũng tính một lượt. Kiểm tra hạn mức thực tế trong Google Cloud Console. Với dev local, bắt đầu bằng cache theo `query + region + page`, gộp yêu cầu trùng đang chạy, tối đa 2 trang theo thao tác người dùng cho mỗi truy vấn trong một phiên. Hết hạn mức thì dựa vào danh mục đã duyệt và nhập link bằng `videos.list` nếu hạn mức cho endpoint đó còn. [Tài liệu hạn mức YouTube Data API](https://developers.google.com/youtube/data/determine_quota_cost).
- Tăng độ phủ theo bộ bài người dùng hay tìm. Bắt đầu với V-Pop, US–UK và K-Pop. Thêm các phát hành từ kênh hoặc playlist album có căn cứ. Thu thập truy vấn không khớp ở mức tổng hợp nếu có cơ chế đồng ý và lưu giữ phù hợp của SW Music. Đo trên bộ truy vấn thử độc lập với các bài dùng để tạo danh mục. Báo riêng số bài tìm thấy, số bài có nguồn nhúng và số bài bắt đầu phát thực tế. Mỗi số có mẫu số và thị trường.

## 6. Thứ tự thực hiện và nghiệm thu

| Giai đoạn | Công việc | Dấu hiệu hoàn thành |
| --- | --- | --- |
| **1 · Sửa nền danh mục** | Gỡ ID sai và chế độ iframe ẩn. Dùng lại review status, ảnh và định danh của spec sửa nguồn. | Các ví dụ trỏ sai từ spec cũ không xuất hiện trong kết quả có nút phát. Dữ liệu lưu giữ đúng bản thu. |
| **2 · Search đã duyệt** | Nối thanh Search hiện tại với thư viện và danh mục YouTube đã duyệt. Bổ sung resolver, `search.list` theo yêu cầu và lượt duyệt ứng viên. | Tìm tên bài/nghệ sĩ có dấu và không dấu. Dán link đi đúng ID. Chuỗi gõ 10 ký tự không tạo request upstream. |
| **3 · Phát YouTube trong app** | Tích hợp panel hiển thị. Phân luồng audio, nhúng, liên kết và lỗi. | Video thử được phép nhúng phát đúng ID trên desktop và mobile. `101`/`150` trả đúng CTA. `153` và autoplay bị chặn có phản hồi riêng. |
| **4 · Hàng đợi và mở rộng** | Đồng bộ hàng đợi, phân trang tìm thêm, bổ sung nguồn đã duyệt theo nghệ sĩ và thị trường. | Test thêm 2 lượt cùng một bài giữ đúng thứ tự. Khi hết quota, tìm kiếm thư viện vẫn chạy. Khi người dùng đóng panel, YouTube ngừng phát. |

### Bộ nghiệm thu tối thiểu

- Dùng ít nhất **30 truy vấn đã gán đáp án**, gồm tên bài có dấu/không dấu, tên nghệ sĩ, hai bản trùng tên, bản remix/live, Official Audio bị chặn nhúng, một nội dung ngoài nhạc từ kênh nghệ sĩ và một video sai ID trong danh mục cũ. Ghi `top_5_hit_rate` trên các truy vấn có đáp án hợp lệ. Mốc nội bộ đề xuất là **ít nhất 90%** trong bộ thử và **0 mục sai được gắn nhãn chính thức** trong mẫu nghiệm thu. Báo riêng kết quả ngoài danh mục địa phương để đo phần mở rộng.
- Chạy ma trận nguồn có quyền nhúng, nguồn chỉ mở link, video riêng tư/mất truy cập, Made For Kids, lỗi mạng, `153`, lỗi cấu hình và quota. Mock trạng thái để test lặp lại. Dùng player chính thức để kiểm thử ít nhất 5 video có phép nhúng ở thị trường mục tiêu. Một lượt phát đạt khi player báo `PLAYING` cho đúng ID và người kiểm tra nghe được bài trong trình duyệt. Ghi ngày thử, thị trường và kết quả.
- Kiểm tra cùng một mục từ Search đến hàng đợi và player dùng cùng `video_id` và ảnh của đúng nguồn. Khi người dùng tìm lần nữa trong lúc đang phát, kết quả mới xuất hiện mà phiên phát giữ nguyên. Khi lỗi, hiển thị đúng lý do, chọn đúng mục kế tiếp nếu đã bật phát tiếp, và giữ trải nghiệm audio local khi API YouTube tạm ngừng.

**Các điểm tích hợp hiện có** gồm [thanh Search trong App](../apps/web/src/App.tsx#L484), [API YouTube resolver](../apps/api/src/app.ts#L125) và [component YouTubeEmbedPlayer](../apps/web/src/components/YouTubeEmbedPlayer.tsx). Giai đoạn triển khai cần chạy impact GitNexus trước khi sửa các symbol liên quan.
