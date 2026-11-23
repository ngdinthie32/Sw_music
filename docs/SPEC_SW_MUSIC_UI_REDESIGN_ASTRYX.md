# Spec triển khai giao diện SW Music với Astryx

**Ngày** 23/11/2026 · **Đối tượng** Agent triển khai frontend và người nghiệm thu

## 1. Mục tiêu

Làm mới toàn bộ giao diện SW Music theo một design system chung. Ưu tiên hành trình **tìm bài → phát → xem hàng đợi → theo dõi lời**. Người dùng luôn nhận ra bài nào đang phát, bài nào sắp đến và mình có thể làm gì nếu nguồn không khả dụng.

Áp dụng Astryx từng luồng cho các thành phần tương tác phổ biến. Thiết kế riêng thanh phát, màn Đang phát, ảnh bìa và lời đồng bộ. Tích hợp qua React Router, player engine, thư viện, tài khoản, API và hợp đồng sự kiện hiện có. Các hạng mục xác minh nguồn YouTube và điều phối phát chuyên sâu dùng [spec Search và YouTube](/D:/Project/Sw_music/docs/SPEC_YOUTUBE_OFFICIAL_SEARCH_AND_PLAYER.md) và [spec độ ổn định player](/D:/Project/Sw_music/docs/SPEC_PLAYBACK_NEXT_RELIABILITY.md).

### Bằng chứng đầu vào

| Quan sát | Công việc cho agent triển khai |
| --- | --- |
| Thanh player và màn Đang phát nhận trạng thái từ những bề mặt khác nhau. Desktop có tải, buffering và lỗi. Sheet mobile chủ yếu dựa vào boolean phát. | Dùng cùng dữ liệu trình bày cho PlayerBar, Now Playing, QueuePanel và vùng lời của nguồn hoạt động. [PlayerBar](/D:/Project/Sw_music/apps/web/src/components/PlayerBar.tsx:84) · [Now Playing](/D:/Project/Sw_music/apps/web/src/components/NowPlayingSheet.tsx:144) · [Nối trạng thái trong App](/D:/Project/Sw_music/apps/web/src/App.tsx:818) |
| Bản trong ảnh có 5 album. Mã hiện tại đã có 24 mục tuyển chọn, một kệ 4 album nổi bật và giới hạn 10/6. Ảnh hoặc danh sách bài của từng mục vẫn cần nguồn đã kiểm chứng. | Xử lý mật độ theo kích thước danh mục và tránh lặp thẻ khi album nổi bật xuất hiện cùng danh sách. [Danh mục tuyển chọn](/D:/Project/Sw_music/apps/web/src/data/curatedAlbums.ts:35) · [Hai khu vực ở trang Album](/D:/Project/Sw_music/apps/web/src/components/AlbumsPage.tsx:305) |
| Nút phát album trên thẻ phụ thuộc `onPlayAlbum`, trong khi route hiện chỉ mount `AlbumsPage` với props mặc định. | Nối thao tác với hành động phát album và hàng đợi hiện có khi nguồn phát phù hợp. [Route Album](/D:/Project/Sw_music/apps/web/src/App.tsx:1423) · [Điều kiện nút phát](/D:/Project/Sw_music/apps/web/src/components/AlbumsPage.tsx:149) |
| CSS cho app, lớp hiệu ứng, hàng đợi và tìm kiếm nạp toàn cục. Màu nhấn hiện tại trong mã là tím `#7c8cff`. | Chuẩn hóa nền, token, thành phần và CSS từng khu vực trước khi mở rộng Astryx. [Điểm nạp CSS](/D:/Project/Sw_music/apps/web/src/main.tsx:5) · [Token hiện tại](/D:/Project/Sw_music/apps/web/src/tokens.css:3) |

## 2. Ngôn ngữ thiết kế

### Màu, tầng nền và mật độ

| Vai trò | Giá trị hoặc quy tắc cho giao diện mới |
| --- | --- |
| Nền app | `#0e1726` |
| Mặt nổi và vùng chọn | `#173751` cho các điểm cần tách lớp. Dùng một mức trung gian tối hơn cho nền panel. |
| Điểm nhấn, tiến độ, focus | `#1fd7f2` |
| Chữ chính | `#e9f5f9` |
| Chữ trên nút cyan | `#0e1726` cho cả chữ và icon. Giữ quy tắc này ở hover, active và khi có spinner. |
| Chữ phụ, viền, lỗi | Tạo token theo vai trò và kiểm tra trên nền thực tế. Trạng thái còn có icon hoặc nhãn, để người dùng nhận biết mà không phụ thuộc riêng vào màu. |
| Khoảng cách và bo góc | Dùng bậc `4/8/12/16/24/32`, theo px. Hàng bài dùng khoảng cách ngắn, phần nội dung lớn dùng khoảng cách rộng. Bo góc dùng chung cho artwork, nút và sheet theo từng loại. |
| Kiểu chữ | Một họ chữ dễ đọc tiếng Việt. H1 trang khoảng 28–36 px trên desktop, 24–28 px trên mobile. Tên bài trong danh sách có cỡ 14–16 px. Kiểm tra dấu, tên dài, tên nghệ sĩ ghép và metadata hai dòng. |

Giữ độ tương phản tối thiểu **4,5:1 cho chữ thường** và **3:1 cho điều khiển hoặc trạng thái nhìn thấy cần thiết**. Chọn cỡ vùng chạm **44 × 44 px** cho các thao tác phát chính trên mobile. Base token dùng chung cho cả app và theme Astryx thông qua một lớp ánh xạ. [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/) · [Cách Astryx ánh xạ theme](https://astryx.atmeta.com/docs/theme)

### Dark mode elevation, 3D soft realism và progressive blur

- **Tầng nền tối.** Ba tầng đọc được bằng chênh sáng giữa nền chính, panel và sheet. Ưu tiên khoảng cách hoặc đường chia hàng nhẹ ở danh sách. Khung viền dành cho điều khiển hoặc trạng thái cần nhận diện.
- **Độ nổi của bìa và nút chính.** Một bóng mềm dưới bìa lớn, một vùng sáng mỏng ở cạnh trên và một mức bóng thấp hơn khi nhấn nút phát. Áp dụng ở màn Đang phát và album tiêu biểu. Thẻ danh sách dùng bìa làm điểm nhấn.
- **Blur tăng dần.** Dùng blur ở lớp nền của player nổi và fade ở mép khung lời. Chữ, timeline, dòng lời hiện hành và nơi đặt focus luôn sắc nét. Cung cấp nền đặc khi hiệu ứng không khả dụng. Đặt lớp phủ sau nội dung tương tác.
- **Chuyển động.** Dùng token hiện có làm mốc, khoảng 120 ms cho phản hồi bấm và 200 ms cho mở panel. Ưu tiên opacity và transform của lớp trang trí. Với `prefers-reduced-motion`, dùng chuyển trạng thái trực tiếp và cuộn lời không mượt tự động. Giữ kích thước vùng điều khiển ổn định giữa các trạng thái.

## 3. Astryx và cách chuyển đổi CSS

1. Kiểm tra phiên bản Astryx tương thích với React 19/Vite đang dùng. Thử `@astryxdesign/core`, theme Neutral và các peer dependency theo tài liệu trong workspace `apps/web`. Nếu chọn tích hợp, ghim phiên bản đã nghiệm thu vào lockfile. Astryx hiện ở Beta. [Repository Astryx](https://github.com/meta/astryx) · [Theme Neutral](https://astryx.atmeta.com/docs/theme)
2. Mapping token vào một `Theme` với chế độ dark. Thử ở một luồng có `IconButton`, `Dialog` hoặc `BottomSheet`, `TabList`, `Tooltip`, `Toast` và `Skeleton`. Artwork, hàng bài, player, scrubber và lyrics thuộc giao diện riêng của SW Music. Mỗi thành phần giữ một nguồn CSS chính khi kết thúc đợt chuyển đổi. [Danh mục component Astryx](https://astryx.atmeta.com/components)
3. Khai báo thứ tự CSS và kiểm tra bằng computed styles trước khi thay nhiều trang. Các rule global cũ cần được thu hẹp theo phạm vi màn đã chuyển, vì CSS ngoài layer có thể thắng style có layer. Kiểm tra nút, dialog, vùng cuộn panel và focus ngay sau khi đưa theme vào. Làm chủ một reset có tác dụng trên cùng tài liệu. [Hướng dẫn migration Astryx](https://astryx.atmeta.com/docs/migration)
4. Dùng tài liệu Astryx để tra component. Nếu dùng CLI có tính năng scaffold, xem diff các tệp được tạo trước khi áp dụng và bảo toàn quy tắc GitNexus của repo. Với Safari mobile, kiểm tra vị trí tooltip/menu, kích thước sheet và hiệu ứng của bàn phím ảo. Overlay neo theo CSS có thể cần bố cục thay thế trên trình duyệt Tier 2. [Hỗ trợ trình duyệt Astryx](https://astryx.atmeta.com/docs/browser-support)

## 4. Khung ứng dụng và responsive

| Bề rộng viewport | Bố cục mục tiêu |
| --- | --- |
| `≤768 px` | Điều hướng đáy, thanh mini-player ngay phía trên, tìm kiếm mở từ thanh đầu trang. Hàng đợi là sheet. Đang phát toàn màn hình có lối về rõ ràng và các mục **Bài hát · Lời bài hát · Hàng đợi** trong cùng ngữ cảnh. |
| `769–1100 px` | Sidebar thu gọn, một vùng nội dung, hàng đợi mở phủ có thể đóng. Thanh player giữ toàn chiều rộng khả dụng. |
| `>1100 px` | Sidebar khoảng 184–224 px, nội dung linh hoạt, hàng đợi phải khoảng 300–340 px khi mở và còn đủ chỗ cho nội dung. Khi vùng nội dung bị ép quá hẹp, dùng panel phủ. |

- Một thanh tìm kiếm dùng chung. Giữ đường vào cũ đang chuyển hướng từ `/search` và một đường tìm album rõ ràng trong trang Album. Cố định thanh player ở shell ngoài vùng thay route. Cộng đủ chiều cao mini-player, điều hướng và `safe-area-inset-bottom` vào khoảng cuộn. Tránh để CTA dưới cùng bị che ở cuối trang hoặc khi bàn phím ảo mở.
- Thứ tự lớp dự kiến là nội dung → điều hướng/player → drawer hoặc sheet → dialog và thông báo cần thấy. Mở một bề mặt ưu tiên tại một thời điểm trên mobile. Với desktop, cho phép panel hàng đợi mở trong khi lướt nếu không che nội dung chính.
- Điều hướng có `aria-current`. Icon button có tên nghe được. Overlay có heading, focus ban đầu và trả focus về nút mở khi đóng nếu nút còn trong DOM. `Esc` đóng lớp trên cùng. `Space` trong input, textarea, `contenteditable` hoặc khi IME đang nhập tiếng Việt phải phục vụ nội dung đang nhập.

## 5. Luồng nghe nhạc

### 5.1. PlayerBar và vùng tiến độ

- Một mô hình trình bày phát dùng chung gồm nguồn hiện hành, ID mục hàng đợi, bài hiện tại, bài tiếp theo từ hàng đang hoạt động, phase, vị trí, thời lượng, lỗi và khả năng thực hiện từng thao tác. Dựng từ snapshot đang có. Component render nhận dữ liệu và callback, tránh tự suy ra nguồn từ bản ghi cũ hoặc đăng ký thêm một listener audio cho cùng nhiệm vụ.
- Desktop đặt metadata bên trái, transport và timeline ở giữa, âm lượng, lời và hàng đợi bên phải. Đặt `min-width: 0` cho metadata, ellipsis cho tên bài/nghệ sĩ và chiều rộng cố định cho đồng hồ. Mobile mini-player có bìa, tên, Play/Pause và thanh tiến độ mảnh. Chạm vùng metadata mở Đang phát. Giữ full title trong Đang phát và nhãn truy cập.
- Dùng lại [SeekBar](/D:/Project/Sw_music/apps/web/src/components/SeekBar.tsx) hoặc giữ hành vi tương đương. Trong khi kéo, hiển thị mốc đang xem trước. Gửi tua khi người dùng chốt. Khi đổi bài, bỏ thao tác đang kéo của bài cũ. Tiến độ playback và spinner có cùng bố cục trong mọi phase.

| Phase | Nút chính và phản hồi |
| --- | --- |
| `idle` | **Chọn bài để nghe**. Nút hoặc timeline chỉ sẵn sàng khi có hành động phù hợp. |
| `loading` | Tên, ảnh và thời gian của bài đích được cập nhật đồng bộ. Spinner ở đúng ô Play, có nhãn **Đang tải**. |
| `buffering` | Giữ bài và vị trí hiện tại. Trạng thái **Đang tải tiếp** dùng vùng phản hồi hiện có, giữ kích thước timeline. |
| `playing` / `paused` | Hiện **Tạm dừng** hoặc **Phát** theo phase đã xác nhận. |
| `awaiting_user` | **Nhấn để phát tiếp** khi trình duyệt cần thao tác. |
| `error` | Giữ bài đang được người dùng chọn. Hiện lý do và thao tác cụ thể **Thử lại**, **Bài tiếp theo** hoặc **Mở trên YouTube** khi có link hợp lệ. |

### 5.2. Hàng đợi

- Hiện **Đang phát** và **Tiếp theo** cùng danh sách thật của nguồn đang hoạt động. Dùng ID của từng lượt xếp để hai dòng trùng bài vẫn thao tác độc lập. Dấu hiệu **Đang phát** gồm chữ/icon, phù hợp cả lúc pause. Thứ tự của gợi ý tự động và bài thêm tay phải khớp những gì Next sẽ sử dụng.
- Menu bài phân biệt **Phát tiếp** và **Thêm cuối hàng đợi**. Xếp lại, bỏ hoặc xóa hàng chỉ tác động đến hàng đang hiển thị và giữ bài đang phát. Chỉ hiện thông báo thành công sau khi tìm được ID mục mới trong hàng hoặc có kết quả thành công của thao tác. Nguồn chưa hỗ trợ xếp hàng hiện trạng thái cùng thao tác khả dụng.
- Công tắc **Phát liên tục** đọc từ bộ điều phối đang hoạt động. Khi tắt, cập nhật trạng thái ở tất cả bề mặt. Đối chiếu ca Next thủ công, refill, lỗi nguồn và hủy chuyển bằng [spec độ ổn định player](/D:/Project/Sw_music/docs/SPEC_PLAYBACK_NEXT_RELIABILITY.md).

### 5.3. Đang phát và lời bài hát

- Desktop có bìa lớn, metadata và vùng lời riêng. Mobile mặc định Bài hát, với đường chuyển nhanh sang Lời bài hát và Hàng đợi. Cả hai dùng cùng nguồn, tiến độ và bài kế thực tế. Hiện trạng thái nhạc không lời khi metadata xác nhận instrumental, trạng thái chưa có lời khi chưa có dữ liệu, và lời tĩnh nếu có văn bản phù hợp.
- Sử dụng quy tắc đồng bộ và tua theo câu của [SyncedLyricsView](/D:/Project/Sw_music/apps/web/src/components/SyncedLyricsView.tsx). Trạng thái tự bám lời dừng khi người dùng cuộn đọc. Đặt nút **↺ Về câu đang hát** căn giữa, cách vùng điều khiển dưới khoảng 16 px hoặc thêm safe area nếu cần. Khi bấm, nối lại theo dõi câu hiện hành. Animation báo dòng đổi nhẹ và tôn trọng reduced motion.
- Trượt quá `8 px` hoặc nhận `pointercancel` thì hủy tương tác tua từ câu lời. Tap rõ hoặc kích hoạt bằng bàn phím mới tua. Giữ cuộn trong khung lời. Với offset đã xác thực của đúng bản thu, dùng offset hiện có trong dữ liệu. Ràng vị trí tua trong thời lượng hợp lệ của nguồn. Trên bài đã đổi, reset tương tác lời và bỏ kết quả tải lời cũ.
- Nút phát audio trực tiếp dành cho tệp hoặc nguồn được phép phát. Nguồn YouTube đủ điều kiện dùng trình phát chính thức hiển thị đầy đủ nếu chức năng đã tích hợp. Mục chỉ có liên kết hiện **Mở trên YouTube**. Những nguồn này đi qua cùng hành động có sẵn từ lớp playback và quy tắc của [spec Search và YouTube](/D:/Project/Sw_music/docs/SPEC_YOUTUBE_OFFICIAL_SEARCH_AND_PLAYER.md). [Yêu cầu player YouTube](https://developers.google.com/youtube/terms/required-minimum-functionality)

## 6. Các trang nội dung

### 6.1. Khám phá và Search

- **Khám phá.** H1 ngắn. Đưa lựa chọn nghe ngay hoặc Daily Mix vào vùng đầu trang ở desktop và mobile. Các kệ có nhãn thể loại hoặc chủ đề, một kiểu thẻ artwork và hành động phù hợp nguồn. Hiện **Xem tất cả** khi kệ còn mục. Trạng thái đang tải hoặc ảnh lỗi giữ tỷ lệ artwork vuông. Gợi ý **Nghe lại** dùng lịch sử của hồ sơ hiện tại khi luồng này có phạm vi tài khoản phù hợp.
- **Search.** Một thanh tìm theo tên bài hoặc nghệ sĩ. Hiển thị kết quả ngay dưới thanh hoặc trong sheet mobile. Dùng gợi ý danh mục hiện có khi gõ và gọi API theo hành động tìm đang được hỗ trợ. Luôn gắn kết quả, lỗi và loading với truy vấn đã gửi. Khi gõ truy vấn mới hoặc đóng, dọn ngay kết quả online thuộc truy vấn cũ và bỏ phản hồi đến trễ.
- Mỗi hàng hiển thị bìa, bài, nghệ sĩ, nguồn và hành động đúng khả năng. Kết quả rỗng, lỗi dịch vụ và kết quả chỉ mở ngoài có nội dung phân biệt. Dùng danh sách kết quả phẳng. Menu và nút phát có focus và accessible name. Khi dùng bàn phím, Enter thực hiện thao tác đang focus, và `Esc` đóng lớp tìm kiếm. Kiểm thử tìm có dấu, không dấu và soạn tiếng Việt.

### 6.2. Album và chi tiết Album

- Thu gọn đầu trang thành **Album**, một dòng mô tả khi cần và bộ lọc. Catalog nhỏ hơn **8 album đủ điều kiện** dùng một lưới **Album tuyển chọn**. Từ 8 trở lên, khi không có truy vấn hoặc bộ lọc, hiện một kệ **Album nổi bật hôm nay** gồm tối đa 4 album và một lưới **Danh mục**. Các mục nổi bật vẫn tìm được trong toàn bộ catalog. Tránh lặp thẻ nổi bật trong lưới ngay bên dưới khi mở trang mặc định. Hiện số mục theo tập đang hiển thị.
- Nhóm nổi bật dựa trên khóa ngày `Asia/Ho_Chi_Minh` và tập album đủ điều kiện. Cùng ngày và cùng tập đầu vào cho cùng ID/thứ tự sau reload. Sang ngày mới cập nhật khi tab đang mở hoặc lấy lại focus. Dùng lại `getDailyFeaturedAlbums` và kiểm tra thời điểm cập nhật ngày của `AlbumsPage`. Danh mục dùng thứ tự ổn định và tie-break theo `release_id`. [Hàm chọn album trong ngày](/D:/Project/Sw_music/apps/web/src/data/curatedAlbums.ts:642)
- Hiện tối đa **10 album desktop** và **6 album mobile** lúc đầu. **Xem thêm album** xuất hiện khi số mục còn lại dương. Khi thu phóng viewport, giữ các mục đã mở thêm nếu khả thi. Khi đổi bộ lọc hoặc query, trả về giới hạn ban đầu và tính trên toàn bộ catalog phù hợp. Dùng metadata thể loại/phát hành từ nguồn, tránh phụ thuộc danh sách tên nghệ sĩ hardcode. Gắn dữ liệu thử nghiệm với nhãn đúng và bề mặt phù hợp.
- Dùng ảnh bìa cùng bản phát hành, tỷ lệ `1:1` và placeholder khi URL thiếu hoặc lỗi. Metadata nêu đúng phạm vi, ví dụ **3 bài có trong SW Music** nếu app chỉ có một phần tracklist. Chi tiết Album dùng một hàng bài chung. Hành động **Phát album** khởi tạo hàng từ các bài có nguồn phát phù hợp theo thứ tự phát hành. Album chỉ có liên kết vẫn xem được danh sách và có CTA theo từng bài. Quay lại lưới giữ bộ lọc, vị trí cuộn và phiên đang nghe.

### 6.3. Yêu thích, Thư viện và Playlist

- Dùng cùng tiêu đề, thanh hành động và hàng bài. **Yêu thích** hiện số bài có thật. Khi chưa có bài, một empty state với **Khám phá nhạc**. Với khách, **Đăng nhập để lưu bài yêu thích** gọi modal hiện có, rồi quay lại ngữ cảnh cũ khi đóng.
- **Thư viện** có luồng nhập audio và trạng thái tệp đang xử lý, tải thất bại, hoặc định dạng không hỗ trợ. Các thao tác thêm hàng và phát cùng hợp đồng với Search. **Playlist cá nhân** giữ CRUD hiện có, feedback rõ sau cập nhật và kiểm tra được trường hợp danh sách trống.

### 6.4. Tài khoản, Cài đặt, Analytics Studio và trang lỗi

- **Đăng nhập, đăng ký, hồ sơ.** Dùng chung field, label, validation và trạng thái gửi. Nội dung của từng bước xác thực và lỗi từ API được giữ đúng nghĩa. Modal đóng bằng Esc, focus quay đúng nút mở. Kiểm thử lỗi xác thực, mất kết nối và chuyển giữa hai form.
- **Cài đặt.** Nhóm chức năng phát, tài khoản và dữ liệu theo heading. Switch mô tả tác dụng bằng chữ, xử lý loading/success/failure. Các lựa chọn privacy và account gọi flow hiện tại.
- **Analytics Studio.** Dùng cùng token màu và typography với sản phẩm. Bảng, bộ lọc, card số liệu và empty state có mật độ phù hợp. Nhãn dữ liệu mô phỏng, dữ liệu công khai và beta luôn thấy. Số thiếu dữ liệu dùng thông báo rõ phạm vi, không suy ra giá trị bằng 0. Các công thức KPI và dữ liệu nguồn thuộc phần phân tích riêng.
- **Không tìm thấy trang / lỗi tải.** Một thông báo rõ, một hành động khôi phục có ích và player phản ánh đúng phiên hiện tại. Không điều hướng lại trang chủ theo cách làm mất hàng đợi.

## 7. Thứ tự triển khai và đầu ra

| Đợt | Thực hiện | Điều kiện chuyển đợt |
| --- | --- | --- |
| **0 · Chụp đường cơ sở** | Agent triển khai kiểm tra Git status, định danh các route và thao tác hiện có. Chạy bộ kiểm hiện hành. Chụp Khám phá, Album, Đang phát và hàng đợi ở desktop/mobile khi localhost truy cập được. | Có danh sách baseline thực tế và các mục chưa chạy được. Đã xác định lỗi có sẵn để phân biệt với hồi quy của bản làm mới. |
| **1 · Nền giao diện và luồng nghe** | Token, CSS scopes, AppShell, component pilot Astryx, PlayerBar, QueuePanel, Đang phát, Lyrics. Dựng màn mobile của Đang phát trước để chốt cảm giác và thao tác. | Các phase render thống nhất. Theo dõi lời, tua, Next, thêm hàng và đổi route qua tiêu chí UI-01 đến UI-05. |
| **2 · Khám phá nội dung** | Khám phá, Search, Album, chi tiết Album và component artwork/hàng bài. Kiểm thử resize, catalog nhỏ, catalog lớn và nửa đêm theo giờ Việt Nam. | Qua UI-06 đến UI-09. Danh sách có thể lướt và truy cập bằng bàn phím. |
| **3 · Thư viện và khu vực hỗ trợ** | Yêu thích, Thư viện, Playlist, Đăng nhập, Tài khoản, Cài đặt, Analytics Studio và trang lỗi. Gỡ rule CSS đã có component thay thế sau khi kiểm tra nơi còn dùng. | Qua UI-10, bộ test và build đạt. Có ảnh trước/sau và danh sách chính xác kết quả kiểm thử. |

Agent triển khai chạy `GitNexus impact` upstream trước khi sửa các symbol có sẵn theo [AGENTS.md](/D:/Project/Sw_music/AGENTS.md). Dùng chỉ mục để tìm caller, sau đó đối chiếu mã khi kết quả trống hoặc `UNKNOWN`. Báo mức HIGH/CRITICAL trước khi sửa. Nếu có commit, chạy `detect_changes` theo quy tắc repo. Áp dụng từng đợt lên branch làm việc phù hợp với trạng thái Git của dự án.

## 8. Ma trận nghiệm thu

| ID | Kịch bản | Điều kiện đạt |
| --- | --- | --- |
| **UI-01** | Phát audio mẫu, đi từ Khám phá sang Album và mở/đóng hàng đợi | Vẫn một phiên, tiến độ không reset, thứ tự bài vẫn đúng. |
| **UI-02** | Next trên bài tải chậm, lỗi hoặc bị từ chối autoplay | Một lần bấm chỉ thử đúng một bài. CTA và nhãn lỗi giống nhau ở PlayerBar và Now Playing. Vị trí nút và timeline không dịch chuyển. |
| **UI-03** | Thêm tiếp theo, thêm cuối và xóa mục mới vừa thêm | Thứ tự hiển thị phản ánh thao tác thực tế. Toast thành công chỉ xuất hiện khi mục có trong hàng. Bài đang phát giữ cùng vị trí. |
| **UI-04** | Cuộn đọc lời, tap câu, cử chỉ `>8 px`, bấm về câu đang hát, đổi bài lúc đang cuộn | Cuộn không tua. Tap và bàn phím tua đúng câu. Nút quay lại khôi phục theo dõi. Đổi bài bỏ trạng thái của lời cũ. |
| **UI-05** | Dùng Tab, Enter, Esc, Space và bộ gõ tiếng Việt | Focus thấy rõ, có thể vận hành mọi nút chính, mở/đóng sheet trả focus đúng, Space không dừng nhạc khi nhập. |
| **UI-06** | Tìm theo tên có dấu/không dấu, gõ truy vấn mới khi kết quả cũ đang tải, lỗi API | Kết quả đúng truy vấn và đúng nguồn. Nội dung lỗi, rỗng và CTA phù hợp. Khi đang nghe, tìm kiếm giữ nguyên playback. |
| **UI-07** | Album với 5 mục, 24 mục, bộ lọc, query và nút Xem thêm | Danh mục nhỏ có một lưới. Danh mục lớn không lặp cùng thẻ trong vùng đầu, đúng giới hạn 10/6. Có album ngoài lượt đầu vẫn tìm được. |
| **UI-08** | Mở Album trước 00:00 và giữ tab qua 00:00 theo giờ Việt Nam | Cùng ngày cho cùng nhóm nổi bật. Ngày mới đổi nhóm và giữ thứ tự ổn định trong danh mục chính. Kiểm thử bằng ngày cố định và công cụ hẹn giờ giả khi có test phù hợp. |
| **UI-09** | Bìa thiếu/hỏng, tên dài có dấu, album chỉ có link và album phát được | Có placeholder đúng kích thước. Vẫn phân biệt được tên bài/nghệ sĩ và nguồn. CTA chỉ chạy hành động có thật. |
| **UI-10** | Các route còn lại ở trạng thái rỗng, tải, lỗi và có dữ liệu | Các route cũ vẫn vào được. Trạng thái đăng nhập, lựa chọn quyền riêng tư và nhãn nguồn Analytics phản ánh dữ liệu trả về. |

### Bàn giao để rà soát

- Chạy `npm.cmd run typecheck`, `npm.cmd test` và `npm.cmd run build`. Ghi output tóm tắt, test bỏ qua và cảnh báo bundle. Tái chạy test hồi quy tập trung khi sửa luồng liên quan, nhất là AlbumsPage, AlbumDetailView, DiscoveryView, playback queue và SyncedLyricsView. Bổ sung ca test khi ma trận trên chưa có phép kiểm tương ứng.
- Nghiệm thu trình duyệt ở **360, 390, 768, 1024 và 1440 px**. Ít nhất một Chromium desktop và một mobile Safari hoặc thiết bị có hành vi tương đương được ghi rõ phương pháp. Kiểm tra safe area, bàn phím, nút chạy/loading/lỗi và reduce motion. Ghi ca nào đã thấy trên trình duyệt thật, ca nào dùng mock.
- Bàn giao ảnh tại 390 px và 1440 px cho **Đang phát, Hàng đợi, Search và Album**, gồm ít nhất một trạng thái lỗi. Kèm danh sách file chính, quyết định về Astryx, các route đã chuyển và bug tồn đọng quan sát được. Báo cáo tiến độ theo ID UI-01 đến UI-10 để người rà soát nghiệm thu độc lập.

**Phạm vi kiểm tra khi viết spec.** Nội dung dựa trên mã hiện tại, ảnh người dùng gửi và tài liệu Astryx. Đợt rà trước có 13 test giao diện đạt, còn localhost không tải được qua trình duyệt kiểm tra. Repo chưa có `HEAD`, nên không thể tạo snapshot provenance của plan GitNexus. Các đường dẫn trên là mốc đối chiếu workspace để agent triển khai kiểm lại trước mỗi đợt.
