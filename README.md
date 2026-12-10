# SW Music

SW Music là ứng dụng nghe nhạc thử nghiệm và dự án portfolio Data Analytics. Dự án dùng React, Fastify và PostgreSQL để kiểm thử cách thu sự kiện phát nhạc, tính KPI chất lượng phát và phân tích lượt nghe theo thời gian.

Hiện dự án có bằng chứng kỹ thuật từ kiểm thử tự động và dữ liệu mẫu. Chưa có kết quả beta đủ để kết luận về hành vi người dùng thật hay hiệu quả gợi ý ngoài tập thử nghiệm.

Giao diện người dùng được xây dựng theo hệ thống thiết kế **Obsidian Glass** quy định trong [`DESIGN.md`](DESIGN.md) và [`apps/web/src/tokens.css`](apps/web/src/tokens.css). Trên màn hình máy tính, ứng dụng vận hành với bố cục **Desktop Floating Bento** ba khung nổi trên nền `#000000`, tích hợp bảng thông tin bài đang phát, hàng đợi trượt 50 bài và lời bài hát đồng bộ. Trên thiết bị di động, giao diện chuyển sang kiến trúc **Mobile Layered Sheet PWA** với thanh phát thu gọn nổi và ngăn xếp tấm trượt phân tầng (LIFO).

## Chạy trên máy

Cần Node.js từ `24.11.0` theo [`package.json`](package.json) và Docker có Compose. Các giá trị kết nối mẫu nằm trong [`.env.example`](.env.example). Chép tệp này thành `.env` nếu cần đổi cấu hình mặc định.

```sh
npm ci
python3 -m pip install -r requirements.txt
npm run db:up
npm run db:migrate
npm run dev
```

- [Ứng dụng](http://127.0.0.1:5173/) và [kiểm tra PostgreSQL cùng schema](http://127.0.0.1:3001/api/ready). Khi API trả `503` với `schema_incomplete`, chạy `npm run db:migrate`.
- [Thư viện cá nhân](http://127.0.0.1:5173/library) phát tệp bạn chọn trong trình duyệt qua IndexedDB. Chọn thêm `.lrc` trùng tên để dùng lời đồng bộ với tùy chọn tương ứng trong **Cài đặt**.
- [Khám phá](http://127.0.0.1:5173/) phát 12 bản audio CC BY 4.0 đi kèm. **Bắt đầu phát** chọn ngẫu nhiên từ các tệp audio đã nhập hoặc từ 12 bản đi kèm khi Thư viện trống. [Ghi công và mã băm từng bài](apps/web/public/music/incompetech/credits.txt)
- [Danh sách đã lưu](http://127.0.0.1:5173/playlists) giữ các liên kết người dùng từng lưu trong trình duyệt để tra cứu.
- [Tài khoản](http://127.0.0.1:5173/account) quản lý hồ sơ, mật khẩu, bài yêu thích và yêu cầu xóa dữ liệu đo lường (xử lý xác thực và quyền riêng tư tại [`apps/api/src/accounts.ts`](apps/api/src/accounts.ts) và [`apps/api/src/telemetryPrivacy.ts`](apps/api/src/telemetryPrivacy.ts)).
- [Analytics Studio](http://127.0.0.1:5173/analytics) mở trên loopback khi chạy local. Trên production, API yêu cầu phiên đăng nhập của tài khoản có UUID trong `ANALYTICS_ADMIN_ACCOUNT_IDS`.

### Tính năng trải nghiệm và chia sẻ mở rộng

- **Hồ sơ Nghệ sĩ (`/artist/:slug`):** Tổng hợp bài hát nổi bật, album tuyển chọn và nghệ sĩ liên quan từ danh mục hiện có ([`ArtistPage.tsx`](apps/web/src/components/ArtistPage.tsx)).
- **Sân khấu toàn màn hình (`CinemaStage` — phím `F`):** Giao diện tập trung toàn màn hình với ảnh bìa cỡ lớn, lời bài hát đồng bộ và tự ẩn điều khiển khi đứng yên ([`CinemaStage.tsx`](apps/web/src/components/CinemaStage.tsx)).
- **Cửa sổ nổi xuyên ứng dụng (`Document Picture-in-Picture`):** Mini-player nổi tách cửa sổ trên các trình duyệt Chromium hỗ trợ, hiển thị lời bài hát hiện tại cùng điều khiển phát cơ bản ([`DocumentPipPlayer.tsx`](apps/web/src/components/DocumentPipPlayer.tsx)).
- **Phòng nghe chung thời gian thực (`SW Live Jam`):** Tạo và tham gia phòng qua mã 6 số hoặc `/jam/:code` đồng bộ qua SSE theo chủ phòng ([`jamRooms.ts`](apps/api/src/jamRooms.ts)); dùng `npm run dev:lan` để mở thử nghiệm trên thiết bị di động cùng mạng LAN.
- **Studio thẻ lời bài hát & liên kết theo mốc thời gian (`/?play=<id>&t=<sec>`):** Xuất thẻ ảnh lời bài hát PNG sạch CORS qua [`/api/artwork-proxy`](apps/api/src/artworkProxy.ts) và tạo liên kết phát trực tiếp tại giây đang nghe ([`ShareStudioModal.tsx`](apps/web/src/components/ShareStudioModal.tsx)).

### Nguồn nhạc và dữ liệu phân tích

SW Music phát audio trực tiếp. Tìm kiếm tra các bản đi kèm và tệp trong Thư viện cá nhân. Mục Yêu thích từ YouTube có thể phát bản audio đã nhập khi tên bài và nghệ sĩ khớp.

Danh mục thử nghiệm trước đây dùng bốn bản CC BY 4.0 của Kevin MacLeod từ migration 014 và metadata Jamendo đã đối chiếu giấy phép. Những nguồn này giải thích phạm vi của snapshot độ phủ và các ca phân tích. Để tái tạo bước nhập Jamendo, đặt `JAMENDO_CLIENT_ID` và `DATABASE_URL` ở server. [Điều khoản Jamendo API](https://devportal.jamendo.com/api_terms_of_use)

```sh
npm run ingest:jamendo -- --dry-run jazz rock relaxation pop
npm run ingest:jamendo -- jazz rock relaxation pop
```

## Dữ liệu và kết quả có thể tái tạo

| Nguồn | Dùng để kiểm tra | Phạm vi kết luận |
| --- | --- | --- |
| [`listenbrainz_sample.listens`](data/fixtures/listenbrainz_sample.listens), `synthetic_fixture` | Cohort W1, phân nhóm hành vi và benchmark gợi ý offline. Tệp có 314 bản ghi từ 36 tài khoản mô phỏng theo định dạng `.listens`. | Đây là dữ liệu sinh cho dự án. Nhãn ListenBrainz chỉ định dạng tệp. |
| `lb_public_dump_v1`, `public_dataset` | Mẫu chọn theo người nghe từ bản dump ListenBrainz CC0, dùng cho cohort và phân nhóm hành vi. | Dashboard chỉ dùng mẫu đạt ngưỡng và có manifest. Kết quả mô tả tập mẫu đã nhập, với giới hạn về nguồn và cửa sổ quan sát. |
| `synthetic` | Kịch bản phát và lịch sử nghe tạo từ seed để kiểm thử SQL, chất lượng dữ liệu và công thức. | Kết quả phản ánh giả định của bộ sinh. |
| [`sample_session_events.json`](data/m0/sample_session_events.json), `synthetic_fixture` | Tệp M0 có 8 sự kiện tổng hợp trong một `play_id`. | Dùng để kiểm tra cách tính thời gian nghe khi pause và seek. Báo cáo từ PostgreSQL phụ thuộc dữ liệu đã nạp vào database. |
| [`tracks_sample.csv`](data/m0/tracks_sample.csv) | Khảo sát khả năng truy cập endpoint qua `Node/HTTP-HEAD`. | Kết quả HTTP chỉ cho thấy endpoint phản hồi tại thời điểm kiểm tra. |
| [Album seed](scripts/seed-albums.ts), dữ liệu minh họa | Kiểm tra danh mục 3NF, thứ tự bài và cách hiển thị Hit Concentration Ratio. | Lượt nghe seed dùng để minh họa phép tính. |

### Bộ sản phẩm phân tích dành cho Data Analyst

1. [Định nghĩa truy vấn và chỉ số báo cáo](scripts/report-numbers.ts) quy định công thức truy vấn, mẫu số, tử số, điều kiện right-censoring và nguồn dữ liệu.
2. [Kiểm định số liệu và báo cáo](scripts/audit-reports.ts) đối chiếu bản ghi chỉ số, nguồn dữ liệu, mẫu số và giới hạn công bố.
3. [Các ca phân tích SQL](data/sql/analysis_cases.sql) bao gồm chất lượng phát, cohort quay lại W1, benchmark gợi ý và đối soát kịch bản.
4. [Notebook](notebooks/sw_music_analytics.ipynb) trình bày kết quả từ cùng bản ghi số liệu với báo cáo.

### Lệnh chạy sinh và nạp dữ liệu

```sh
# Sinh và nạp dữ liệu tổng hợp vào database thử
npm run data:generate:synthetic
npm run data:validate:synthetic
```

Chạy các lệnh sau trên database local mới để tái tạo kết quả từ fixture mặc định. Số test lấy từ báo cáo Vitest của phiên bản đang chạy.

```sh
npm run typecheck
npm test
npm run build
npm run db:check
npm run db:seed:albums
npm run etl:listenbrainz
npm run eval:recommender
npm run etl:reduce
npm run reports:build
npm run reports:notebook
npm run reports:audit
```

`eval:recommender` in cỡ mẫu, kích thước danh mục train, NDCG@10, độ phủ, precision và recall. `etl:reduce` đối soát các lượt phát hiện diện trong dữ liệu thô. `reports:build` tổng hợp bản ghi số liệu và cập nhật báo cáo. `reports:notebook` chạy notebook bằng Python và lưu output, sau đó `reports:audit` đối chiếu các sản phẩm phân tích.

CI chạy `npm run test:integration` sau migration trên PostgreSQL thử. Khi chạy local, chỉ định `TEST_DATABASE_URL` tới một database kiểm thử đã migrate. Bộ test kiểm tra điều kiện ghi `real_beta`, phiên bản khóa HMAC, sự kiện trùng và việc xóa dữ liệu thô cùng fact sau khi rút đồng ý. [`reports:audit`](scripts/audit-reports.ts) đối chiếu bản ghi số liệu, output của notebook và cách diễn đạt trong `README.md`.

API mặc định đọc `real_beta` cho KPI phát và `public_dataset` cho cohort và benchmark. Mở [cohort fixture](http://127.0.0.1:3001/api/analytics/cohort-segments?data_origin=synthetic_fixture), [benchmark fixture](http://127.0.0.1:3001/api/analytics/recommender-benchmark?data_origin=synthetic_fixture) hoặc [KPI chạy thử nội bộ](http://127.0.0.1:3001/api/analytics/playback-kpi?data_origin=internal_dogfood) để kiểm tra đúng nguồn.

### Dùng dữ liệu công khai

Tải bản dump chính thức và giải nén vào `data/raw/`. Thiết lập `LB_DUMP_NAME`, `LB_DOWNLOADED_AT`, `LB_WINDOW_START`, `LB_WINDOW_END` theo UTC và `LB_PSEUDONYM_KEY` bằng khóa riêng 32 byte dạng hex. `LB_WINDOW_END` là mốc cuối loại trừ. Tên đăng nhập được thay bằng mã HMAC khi tạo bản trích xuất. Thư mục raw và bản trích xuất nằm trong cấu hình bỏ qua của Git. [Nguồn và định dạng dump ListenBrainz](https://listenbrainz.readthedocs.io/en/latest/users/listenbrainz-dumps.html).

```sh
npm run data:prepare:public -- data/raw/<duong-dan-thu-muc-listens>
npm run data:import:public
npm run eval:recommender -- lb_public_dump_v1
npm run reports:build
```

### Bật đo lường có đồng ý

Máy chủ mặc định tắt collector local. Để kiểm thử trên loopback, cấu hình `TELEMETRY_DEV_ENABLED=true`, khóa riêng `TELEMETRY_HMAC_KEY` 32 byte dạng hex và phiên bản `TELEMETRY_HMAC_KEY_VERSION`. Sau khi đăng ký, quản trị viên phân loại tài khoản thử nghiệm thành `internal` trong `app.account_users.account_class`. Người dùng bật đo lường trong **Cài đặt**. Việc rút đồng ý dừng gửi sự kiện. Thao tác xóa trong **Tài khoản** thu hồi đồng ý đồng thời xóa dữ liệu thô và fact có thể liên kết.

Trên production, `npm run start -w @swmusic/api` cần `NODE_ENV=production`, `WEB_ORIGIN` HTTPS chính xác và `TRUSTED_PROXY_CIDRS` của reverse proxy kết thúc TLS. Proxy ghi đè các forwarded headers và phục vụ `/api` cùng origin với web. PostgreSQL từ xa cần `sslmode=verify-full`. Hồ sơ và yêu thích kiểm tra `X-SWMusic-Account` khớp với cookie phiên. Chỉ phiên có đồng ý của tài khoản `external` mới có thể sinh `real_beta` từ danh mục cho phép đo.

Retention vận hành dùng mốc 60 ngày cho raw đã đối soát và 180 ngày cho fact theo thời điểm máy chủ nhận sự kiện cuối. Cung cấp `DATABASE_URL` tường minh, chạy `npm run etl:reduce` rồi `npm run data:prune:telemetry` để xem số dòng. Thêm `-- --apply` khi muốn áp dụng. Chưa cấu hình lịch chạy tự động.

```sh
node --input-type=module -e 'import fs from "node:fs"; const rows = fs.readFileSync("data/fixtures/listenbrainz_sample.listens", "utf8").trim().split(/\r?\n/).map(JSON.parse); console.log({ rows: rows.length, users: new Set(rows.map(row => row.user_name)).size });'
node --input-type=module -e 'import fs from "node:fs"; const events = JSON.parse(fs.readFileSync("data/m0/sample_session_events.json", "utf8")); console.log({ events: events.length, plays: new Set(events.map(event => event.play_id)).size, origins: [...new Set(events.map(event => event.data_origin))] });'
docker compose exec -T db psql -U swmusic -d swmusic -c 'SELECT data_origin, count(*) FROM dw.fact_playback GROUP BY data_origin ORDER BY data_origin;'
docker compose exec -T db psql -U swmusic -d swmusic -c 'SELECT data_origin, count(*) FROM dw.lb_listens GROUP BY data_origin ORDER BY data_origin;'
```

## Luồng dữ liệu và migration

Player phát sự kiện theo [hợp đồng sự kiện](packages/contracts). API nhận batch và PostgreSQL lưu sự kiện thô trong `telemetry.events`. Reducer gom mỗi lượt phát thành một dòng trong `dw.fact_playback`. Pipeline lịch sử nghe lưu manifest, tạo cohort và phân nhóm. Benchmark gợi ý chia dữ liệu theo thời gian để đánh giá offline.

| Migration | Phạm vi |
| --- | --- |
| `001` | Sự kiện telemetry, danh mục và danh sách phát |
| `002` | Danh mục bản thu 3NF, bảng lượt phát và watermark |
| `003` | Lịch sử nghe và manifest dữ liệu |
| `004` | Đợt đánh giá và kết quả recommender |
| `005` | Dữ liệu album và lời đồng bộ |
| `006` | Hồ sơ duyệt nhà cung cấp và bài hát |
| `007` | Phân loại nguồn dữ liệu, hồ sơ chính sách giấy phép và trạng thái duyệt |
| `008` | Tài khoản, thông tin xác thực và phiên đăng nhập |
| `009` | Danh sách yêu thích theo tài khoản |
| `010` | Đồng ý đo lường, mã giả danh, cách ly dữ liệu cũ và xóa theo tài khoản |
| `011` | Metadata lấy mẫu từ dump công khai và thời gian quan sát trước cohort |
| `012` | Manifest kịch bản tổng hợp và đối soát kết quả qua reducer |
| `013` | Cách ly fact tổng hợp cũ thiếu sự kiện và manifest để truy vết |
| `014` | Danh mục bốn bài CC BY 4.0 tự phục vụ và kiểm tra quyền đo |
| `015` | Đưa metadata Jamendo mẫu về chờ duyệt và phân loại fixture từ nhãn đã lưu |
| `016` | Phân nhóm kệ Jamendo theo thể loại |
| `017` | Ngừng phát và đo các nguồn chưa được xác minh do seed album cũ tạo |
| `018` | Thêm tám bản CC BY 4.0 vào danh mục phát, chưa bật thu sự kiện cho tám bản mới |
| `019` | Bảo vệ fact sau retention (raw_pruned_at), bỏ ORDER BY trong view cohort, thêm phân khúc hành vi và sửa recency |

Các tệp SQL nằm trong [`db/migrations`](db/migrations). Các phần chính khác gồm [`apps/web`](apps/web), [`apps/api`](apps/api), [`packages/contracts`](packages/contracts), [`data/sql`](data/sql), [`scripts`](scripts), [`tests`](tests) và đặc tả giao diện [`DESIGN.md`](DESIGN.md).

Các chỉ số `real_beta` được giữ ở trạng thái `withheld` theo quy tắc kiểm định trong [`scripts/report-numbers.ts`](scripts/report-numbers.ts) và [`scripts/audit-reports.ts`](scripts/audit-reports.ts). Thời gian quan sát và dữ liệu nghe công khai đạt ngưỡng là các đầu vào còn cần bổ sung.
