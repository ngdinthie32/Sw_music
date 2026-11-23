# Spec sửa lỗi không phát được và Next nhảy nhiều bài

**Ngày rà soát** 22/11/2026 · **Phạm vi** SW Music, player audio, chế độ YouTube, hàng đợi và trạng thái giao diện

## 1. Chẩn đoán bản hiện tại

| Mức độ | Phát hiện | Hệ quả và bằng chứng |
| --- | --- | --- |
| P0 | Đường chạy YouTube hiện tại đưa mọi mã lỗi vào nhánh báo chặn nhúng. Nhánh này có bộ hẹn giờ **200 ms** và đặt lại bộ đếm khi nạp lô đề xuất. | Bấm Next một lần có thể gặp bài lỗi, sau đó các lần chuyển tự động nối tiếp. Ngay cả lỗi nhận diện trang hoặc lỗi player cũng đi qua đường này. Bộ đếm có thể mất tác dụng qua lô mới. [`App.tsx`](../apps/web/src/App.tsx#L1028), [`YouTubeEmbedPlayer.tsx` · `onError`](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L474), [hẹn giờ xử lý lỗi](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L324). |
| P0 | Bấm bài từ Search gắn cả kho gợi ý YouTube vào lựa chọn. Nếu bài không nằm trong kho, player dùng vị trí `0`. | Có thể phát sai bài ngay lần bấm đầu tiên, đặc biệt với kết quả YouTube online chưa có trong danh mục tuyển chọn. [`App.tsx` · hàng kết quả](../apps/web/src/App.tsx#L662), [`YouTubeEmbedPlayer.tsx` · chọn vị trí đầu](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L390). |
| P0 | Hàng đợi hiển thị và hàng đợi player có thể khác nhau sau khi nạp lô mới. Lúc đồng bộ chưa khớp, nhánh lỗi có thể thoát sớm và Next bị bỏ qua. | UI lấy danh sách ban đầu hoặc một nhóm gợi ý. Click dòng quy đổi theo vị trí hiện tại. Nếu lô trả về lệch thứ tự, một dòng có thể chọn bài khác hoặc nút Next không phản hồi. [`App.tsx` · danh sách hiển thị](../apps/web/src/App.tsx#L547), [chọn dòng](../apps/web/src/App.tsx#L1044), [`YouTubeEmbedPlayer.tsx` · đồng bộ khi nạp lô](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L272), [nút Next](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L412). |
| P0 | Nút **Phát liên tục** trên QueuePanel và player YouTube đọc hai trạng thái khác nhau. | Tắt nút trong QueuePanel có thể vẫn để YouTube tự nạp bài khác. Nút đang sửa trạng thái của luồng audio, còn YouTube có cờ riêng mặc định bật. [`App.tsx` · công tắc hàng đợi](../apps/web/src/App.tsx#L1041), [`YouTubeEmbedPlayer.tsx` · điều kiện nạp tiếp](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L223). |
| P1 | Audio native gọi cập nhật vị trí hàng đợi trước khi `player.load()` hoàn tất. Các lệnh Next từ các bề mặt điều khiển chưa có chốt chuyển bài dùng chung. | Nhiều lần bấm khi đang tải có thể tiêu thụ nhiều mục. Trạng thái bài cũ có thể hiện tạm dừng trước khi bài mới hiện tải. Luồng `ended` có kiểm tra kết thúc bất thường, nhưng chưa bắt buộc bài phải từng phát. Tần suất những lỗi này ngoài trình duyệt chưa được đo. [`App.tsx` · chuyển bài native](../apps/web/src/App.tsx#L407), [`engine.ts` · kết thúc lượt phát](../apps/web/src/player/engine.ts#L286). |
| P1 | Search có thể trả video chưa xác minh chính thức và chưa kiểm tra quyền nhúng. Resolver quy nhiều lỗi upstream thành `404`. | Kết quả xuất hiện với nút phát dù thiếu bằng chứng bài khả dụng. `oEmbed` hoặc có ảnh chỉ cho thấy lấy được một phần metadata. Nhánh dự phòng khi thiếu API key đọc HTML YouTube, phụ thuộc cấu trúc trang và không cung cấp trạng thái phát. [`app.ts` · resolver](../apps/api/src/app.ts#L148), [tìm kiếm không có khóa](../apps/api/src/app.ts#L211), [render kết quả](../apps/web/src/App.tsx#L712). |
| P1 | Thông tin YouTube đang phát được ghép từ các cập nhật rời. Mỗi lần gọi `openYouTube` đổi bài mà chưa khởi tạo lại trạng thái phát tương ứng. | Tên, ảnh, thời lượng và thanh tua có thể tạm phản ánh các bài khác nhau. Khi báo lỗi nhúng chỉ ở component ẩn, người dùng có thể chỉ thấy nút trở lại Play rồi đổi bài. [`App.tsx` · mở nguồn và ghép cập nhật](../apps/web/src/App.tsx#L110), [`YouTubeEmbedPlayer.tsx` · xuất trạng thái](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L289), [cập nhật metadata riêng](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L513). |
| P1 | Nút Play hoặc Next có thể được bật trước khi YouTube báo sẵn sàng. | Khi `controls.current` chưa được gắn, thao tác kết thúc im lặng. Bề mặt mobile cũng cần dùng cùng trạng thái và bộ điều khiển của nguồn hiện tại. [`App.tsx` · PlayerBar](../apps/web/src/App.tsx#L1003), [Now Playing](../apps/web/src/App.tsx#L1109), [`YouTubeEmbedPlayer.tsx` · gắn điều khiển](../apps/web/src/components/YouTubeEmbedPlayer.tsx#L405). |

**Phạm vi kiểm chứng.** Các đường đi trên được đối chiếu theo mã hiện tại. Chỉ mục GitNexus không trùng số dòng của workspace, nên đường gọi được xác nhận lại trong mã nguồn. `npm.cmd test` chạy được **145 test đạt, 3 test bỏ qua**. Test YouTube hiện có dùng player mô phỏng và không bao phủ nhánh iframe ẩn mà `App` đang bật. Cần xác nhận lỗi trên bài cụ thể trong trình duyệt khi có ID nguồn, hệ điều hành và mã lỗi của lần phát.

**Ca tái hiện độc lập.** Với chính component YouTube và provider mô phỏng, một lần Next chọn B. Lỗi `153` từ B làm player chọn C sau 200 ms. Lỗi `5` từ C làm player chọn D sau 200 ms nữa. Một lần bấm tạo ba lệnh chọn bài. Kiểm tra riêng callback audio native cho thấy `ended` trước `playing` vẫn gọi chuyển bài khi thời lượng mô phỏng là 4 giây. Hai phép thử kiểm chứng đường chạy lỗi trong app, chưa xác nhận lỗi hay quyền phát của bất kỳ video thật cụ thể nào.

## 2. Hành vi sửa cần chốt

| Thao tác hoặc sự kiện | Hành vi mong đợi |
| --- | --- |
| Bấm **Next** một lần khi đang có mục tiếp theo | Chọn đúng một mục kế tiếp và hiển thị tên/ảnh của mục đó ở trạng thái **Đang tải**. Khi player báo đã phát, hiện Pause. |
| Bấm Next nhiều lần khi lần đầu còn chuyển | Giữ một lệnh đang thực hiện. Nút Next từ PlayerBar, sheet, phím tắt và Media Session phải đi qua cùng chốt. Khi lần đó xong hoặc báo lỗi, bấm tiếp hoạt động bình thường. |
| Chọn một kết quả Search ngoài kho đề xuất | Phát đúng bản thu và đúng ID đã bấm. Gợi ý chỉ được thêm sau mục đã chọn. Khi không đủ điều kiện phát, hiện hành động thích hợp ngay trên mục đó. |
| Bài mới lỗi sau một lần chọn hoặc Next | Dừng tại bài đó, hiện lý do cùng **Thử lại**, **Mở trên YouTube**, hoặc **Bài tiếp theo** tùy lỗi. Quy tắc này cũng áp dụng khi đang bật nghe liên tục. |
| Bài kết thúc tự nhiên | Chuyển một lần theo hàng đợi và repeat hiện hành. Chỉ nạp thêm đề xuất khi bật nghe liên tục và còn ứng viên phù hợp. |
| Mục do nghe liên tục chọn gặp lỗi nguồn | Có thể tự chọn mục hợp lệ tiếp theo khi người dùng đã bật nghe liên tục. Tối đa **2 lần bỏ qua** trong một chuỗi lỗi, kể cả qua lô mới. Sau đó dừng, giữ hàng đợi và báo lý do. Một lần phát ổn định hoặc thao tác tiếp tục rõ ràng mới làm mới ngân sách. |
| Nút Play được bấm nhưng trình duyệt chặn tự phát | Giữ nguyên bài và vị trí. Hiện **Nhấn để phát tiếp**. Chờ thao tác người dùng. |
| Người dùng Pause, chọn bài khác, đóng giao diện phát hoặc đổi nguồn | Hủy thao tác thử lại, chuyển tự động và kết quả đến trễ thuộc phiên trước. |

Các ngưỡng trên là mặc định đề xuất để nghiệm thu. Bản đầu ưu tiên điều khiển dễ đoán và giữ đúng thứ tự hàng đợi.

## 3. Thiết kế luồng chuyển bài

### 3.1. Một nơi quyết định Next

1. Dùng chung một bộ điều phối cho PlayerBar, Now Playing trên mobile, QueuePanel, phím tắt và Media Session. Truyền lý do `user_next`, `user_select`, `natural_end` hoặc `auto_recover`. Khi nhận lệnh, chụp vị trí và mục đích tại thời điểm đó. Kiểm tra nguồn trước khi dừng audio đang phát. Lệnh sai hoặc hết hàng đợi trả trạng thái cụ thể. Khi adapter chưa sẵn sàng, hiện **Đang kết nối trình phát** và khóa lệnh điều khiển phụ thuộc adapter cho tới khi có phản hồi hoặc timeout.
2. Một mục hàng đợi có `queue_item_id` riêng cho từng lần thêm và `source_id` cho bản phát đó. Lần chuyển có `transition_id`, mỗi lượt thử phát có `playback_session_id`. Hai lần thêm trùng bài có hai mục độc lập. Gán lỗi và tiến độ theo đúng lần thử, chỉ giải phóng chốt cho lần đang chờ. `error`, `ended` hoặc timeout trùng cho cùng lần thử chỉ được xử lý kết thúc một lần.
3. Giữ một snapshot với mục đang chọn, mục đang nghe, trạng thái và metadata cùng nguồn. Sau khi chấp nhận Next, cập nhật tên/ảnh của bài đích một lần, đặt thanh tua về `0` và khóa tua đến khi có thời lượng hợp lệ. Hiện `loading` cho khởi động, `buffering` cho gián đoạn giữa bài, `playing` khi nhận tín hiệu phát, `paused`, `awaiting_user` hoặc `error` khi cần. Tách cập nhật thời gian khỏi cập nhật cả danh sách để hạn chế giật UI. Icon, chiều cao player và bề rộng timeline giữ ổn định giữa các trạng thái.
4. Cho app làm chủ thứ tự hàng đợi. Với nguồn YouTube, ưu tiên gọi player hiển thị theo ID của từng mục đã duyệt, để app quyết định chuyển khi có `ended` hợp lệ. Nếu dùng playlist YouTube ở một chế độ riêng, dùng đúng thứ tự provider đã xác nhận và chỉ một bên điều khiển việc tự chuyển. Khi chưa có xác nhận lô mới, ghi **Đang tải thêm bài**, đặt thời hạn và giữ vị trí đã biết. Có timeout hoặc lỗi thì thoát trạng thái chờ, hiện nút thử lại và bảo toàn danh sách. Thêm hoặc sắp thứ tự mục không tải lại bài đang nghe.
5. Chấp nhận `natural_end` chỉ từ phiên hiện tại đã bắt đầu phát. Với `HTMLAudioElement` được tái sử dụng, đối chiếu cả nguồn hiện tại và trạng thái `ended` của phần tử trước khi chấp nhận callback. Audio trả `ended` khi chưa `playing` hoặc có thời lượng bất thường được xử lý như lỗi khởi động. Đặt watchdog cho lần tải đầu (đề xuất **12 giây**) và thao tác chờ nạp lô (đề xuất **5 giây**). Chốt lỗi khởi động sau khi hết hạn hoặc tín hiệu lỗi. Chờ người dùng bấm khi có lỗi autoplay. Bỏ cập nhật tiến độ và sự kiện của nguồn cũ sau khi chuyển phiên.

### 3.2. Chặn chuỗi lỗi và tránh tua nhầm bài

- Dùng cùng trạng thái **Phát liên tục** cho UI và bộ điều phối nguồn đang hoạt động. Khi tắt, hủy lệnh tự chuyển và tự nạp lô đang chờ, đồng thời giữ các mục người dùng đã thêm. Hủy watchdog và timer khi chuyển bài, đổi nguồn, pause hoặc unmount. Trước khi tự chuyển, kiểm tra lại phiên, mục vẫn đang được chọn, quyền phát của mục kế và trạng thái nghe liên tục. Refill phải chia sẻ cùng ngân sách bỏ qua. Không làm mới ngân sách chỉ vì thay lô hoặc nhận tín hiệu `playing` thoáng qua. Mốc thử đề xuất là nghe được ít nhất **3 giây** hoặc theo dấu hiệu phát ổn định phù hợp.
- Mỗi lượt nghe liên tục loại nguồn đã xác nhận lỗi vĩnh viễn khỏi ứng viên của lượt hiện tại. Lỗi mạng được thử lại có giới hạn. Lỗi cấu hình trang, lỗi autoplay và lỗi xác thực tác động theo provider hoặc phiên, không dùng để đánh dấu bản ghi của từng bài.
- Debounce riêng sự kiện theo dõi seek nếu cần. Máy trạng thái phát nhận một giá trị tua đã xác nhận từ giao diện. Tua thuộc ID phiên đang phát. Nhấn Next trong lúc kéo thanh tua hủy seek cũ và khởi tạo vị trí bài mới. Tua không kích hoạt chuyển bài ngoài trường hợp thực sự đi đến kết thúc của bài đã phát.

## 4. Phân loại bài không phát được

| Lỗi | Hiển thị hoặc khôi phục | Tác động đến lần chuyển |
| --- | --- | --- |
| YouTube `101` hoặc `150` | **Video không cho phát nhúng**. Hiện **Mở trên YouTube** nếu link còn dùng được. Có thể dùng nguồn audio trực tiếp của đúng bản thu nếu được phép. | Có thể bỏ qua trong luồng tự động đã bật và còn ngân sách. Cập nhật trạng thái nguồn, giữ bài đã lưu. |
| YouTube `100`, video không còn truy cập được | **Nguồn không khả dụng**. Đối chiếu lại metadata trước khi ghi kết luận dài hạn. | Giữ mục đã lưu. Xem xét nguồn hợp lệ khác của đúng bản thu. |
| YouTube `153` | **YouTube không nhận diện được trang phát**. Kiểm tra origin/Referer của iframe chính thức và môi trường triển khai. | Dừng phục hồi tự động ở provider đó. Giữ trạng thái duyệt của bài. |
| YouTube `2` | **ID nguồn không hợp lệ**. Đưa mục nguồn về hàng chờ kiểm tra ID và metadata. | Không dò một video khác theo tên gần giống để thay. |
| YouTube `5`, lỗi mạng hoặc timeout | **Chưa tải được bài** và nút **Thử lại**. Tối đa một lần thử lại tự động trong luồng nghe liên tục, nếu vẫn là phiên hiện tại. | Giữ phiên để người dùng thử lại. Hết ngân sách tự động thì dừng rõ lý do. |
| `NotAllowedError` hoặc `onAutoplayBlocked` | **Nhấn để phát tiếp**. | Không chuyển bài. |
| Tệp audio local đã mất, không giải mã được hoặc nguồn không hợp lệ | Báo cụ thể **Tệp không còn trong thư viện**, **Định dạng không được hỗ trợ** hoặc **Bài chưa có nguồn phát**. Có thể cho gắn lại tệp hoặc thử lại khi phù hợp. | Tránh để Next im lặng. Giữ đúng mục khi người dùng chủ động chọn. |

Theo tài liệu YouTube, `101` và `150` là quyền nhúng do chủ video đặt. Hỗ trợ YouTube trong app dùng iframe chính thức hiển thị, chỉ với nguồn cho phép nhúng, và giữ hành động mở link khi thích hợp. Chế độ chỉ nghe dùng tệp hoặc nguồn có quyền phát audio trực tiếp. Cần gỡ nhánh iframe ẩn khỏi bản sửa. [Mã lỗi IFrame](https://developers.google.com/youtube/iframe_api_reference#onError), [yêu cầu trình phát nhúng](https://developers.google.com/youtube/terms/required-minimum-functionality), [chính sách YouTube](https://developers.google.com/youtube/terms/developer-policies#i.-additional-prohibitions).

### Điều kiện để hiện nút phát

- Nguồn native phải được hỗ trợ và có tệp hoặc URL phù hợp với chính sách nguồn. Nguồn YouTube phải đúng bản Official Audio/Art Track đã xác minh, lấy ảnh và metadata từ cùng ID. Kiểm tra metadata qua `videos.list` với `status`, `contentDetails` và `snippet`. `status.embeddable` là tín hiệu sàng lọc, player mới xác nhận phát được trong phiên. Các bài chỉ mở liên kết, nội dung ngoài nhạc và mục chờ duyệt không đưa vào pool phát tiếp. [YouTube Video resource](https://developers.google.com/youtube/data/reference/rest/v3/videos).
- Gỡ nhánh tìm kiếm đọc HTML khi thiếu API key. Dùng kết quả thư viện hoặc danh mục đã duyệt có sẵn và báo trạng thái cấu hình. `YOUTUBE_DATA_API_KEY` phía backend chỉ giúp xác minh metadata của video công khai. Ca sửa Next và trạng thái player không cần đổi `.env`. [Spec Search và Player · cấu hình](SPEC_YOUTUBE_OFFICIAL_SEARCH_AND_PLAYER.md#5-env-hạn-mức-và-kế-hoạch-tăng-độ-phủ).

## 5. Thứ tự triển khai và tiêu chí nghiệm thu

| Bước | Việc chính | Điều kiện hoàn thành |
| --- | --- | --- |
| **P0.1 · Dừng nhảy bài** | Bỏ đường chạy iframe ẩn và timer chuyển bài khi bấm phát/Next thủ công. Phân loại lỗi và thông báo ngay trên player. | Một click chỉ thử đúng một mục. `101`, `150`, `153` và autoplay bị chặn có hành vi khác nhau. |
| **P0.2 · Đồng bộ Next và hàng đợi** | Điều phối chuyển bài theo phiên, chọn với ID mục đầy đủ, đồng nhất điều khiển desktop/mobile và xử lý hết lô. | Bấm bài ngoài kho gợi ý vẫn ra đúng bài. `ended` trùng với Next và sự kiện cũ không làm vượt mục. Bấm vào queue sau khi refill chọn đúng dòng. |
| **P1 · Ổn định trạng thái phát** | Phản hồi tải, buffering, lỗi, chống click dồn. Giới hạn phục hồi khi nghe liên tục và hủy khi người dùng can thiệp. | Bài mới có metadata nhất quán ngay khi chọn. Spinner biến mất khi có trạng thái kết thúc. Hàng đợi dừng sau 2 lần bỏ qua tự động nếu tiếp tục lỗi. |
| **P2 · Kiểm tra nguồn trước khi phát** | Gắn trạng thái nguồn đúng với kết quả Search, thư viện và pool tự động. Chạy kiểm tra bằng nguồn hợp lệ, nguồn bị hạn chế và audio local. | Mục chỉ có liên kết không xuất hiện trong hàng đợi audio. Hết quota hoặc thiếu khóa YouTube không ảnh hưởng nghe tệp local. |

### Ca kiểm thử bắt buộc

1. **Next bình thường**. Với hàng A → B → C, một lần Next từ A chỉ gọi mở B một lần. Nếu B tải chậm và người dùng bấm dồn, vẫn ở B cho đến khi hoàn tất hoặc báo lỗi. Bấm Next sau đó mới tới C.
2. **B lỗi**. B nhận `150` rồi cùng lúc nhận callback lỗi/lần chuyển trễ. Khi tới B từ thao tác tay, dừng ở B với CTA phù hợp. Khi tới B từ nghe liên tục, C chỉ được gọi một lần trong phạm vi ngân sách. Lỗi `153` hoặc `onAutoplayBlocked` giữ nguyên B.
3. **Callback đến muộn**. `ended` của A đến sau Next đang tải B. Sau đó một `error` cũ xuất hiện. Cả hai không được làm đổi B. Thêm trường hợp `ended` lặp và audio chưa từng `playing` đã báo `ended`.
4. **Bài ngoài pool và trùng mục**. Bấm bài từ Search không nằm trong kho gợi ý, phát đúng ID đã chọn. Xếp cùng một bài hai lượt và hai ID có chung tiền tố. Sau khi refill, click từng dòng phải phát đúng lượt tương ứng.
5. **Lô lệch hoặc không hoàn tất**. Mô phỏng lô mới trả sai thứ tự hoặc không phản hồi. Nút điều khiển thoát chờ sau timeout, không nhảy sang mục đoán. Khi ba mục tự động lần lượt lỗi xuyên ranh giới hai lô, thực hiện tối đa hai chuyển phục hồi rồi dừng. Pause hoặc tắt **Phát liên tục** trong thời gian chờ phải hủy chuyển còn treo.
6. **Desktop và mobile**. Thử click, Enter, phím Media, Now Playing, click queue và Next trong lúc kéo timeline. Ghi lại `transition_id`, `queue_item_id`, lý do, trạng thái cuối và thời gian bắt đầu. Trong bản debug, tránh ghi URL tệp cá nhân, khóa API và dữ liệu tài khoản. So sánh nguồn thực tế phát với thứ tự hiển thị.

**Điều kiện chốt**. Các ca trên chạy bằng mock để tái hiện được thứ tự sự kiện. Kiểm tra thủ công với tệp audio hợp lệ, tệp không đọc được và video cho phép nhúng trên ít nhất một desktop và một mobile. Ghi ID nguồn, hành động, trạng thái cuối và thời điểm cho các bài lỗi. Đối chiếu riêng số lần người dùng bấm Next và số lần app tự chuyển.

Spec này là bản đặc tả lỗi phát. Khi triển khai, dùng chung quy tắc xác minh nguồn với [spec sửa danh mục](SPEC_YOUTUBE_MUSIC_SOURCE_RELIABILITY.md) và [spec Search và Player](SPEC_YOUTUBE_OFFICIAL_SEARCH_AND_PLAYER.md). Các đề xuất hẹn giờ 200 ms, phát bằng iframe ẩn và hàng đợi luôn tự nạp trong [spec tích hợp](SPEC_SW_MUSIC_YOUTUBE_OFFICIAL_INTEGRATED.md#34-xử-lý-sự-cố-iframe--nghe-nhạc-liên-tục) cần thay bằng tiêu chí P0/P1 ở trên.
