# Triển Khai SW Music Trên 1 VPS HTTPS (2 vCPU / 4 GB RAM)

Hướng dẫn này đóng gói trọn bộ **PostgreSQL 17 + Fastify API (Node 24) + Nginx Reverse Proxy / SPA** trên một máy chủ Ubuntu `24.04 LTS` (`2 vCPU / 4 GB RAM`), hỗ trợ cả hai hồ sơ vận hành từ cùng một kiến trúc mã nguồn:

- **Chế độ `3A` — Bản Công Khai (`Sw_music`, nhánh `develop` / `main`):**
  - Khách (Guest) duyệt và phát nhạc tự do; khung nhúng video YouTube chính thức hiển thị công khai (`>= 200×200px`, `356×200` trên Desktop và `240×200` trên Mobile).
  - Không chứa bất kỳ dòng mã HTML scraping nào (`optionalSearchAdapter.ts` là stub trung tính trả `null`); tìm kiếm trực tuyến đi qua **YouTube Data API v3** (`100 units/truy vấn mới`) kết hợp cache PostgreSQL `24h–7 ngày` (`app.youtube_search_cache`).
- **Chế độ `3P-1` — Bản Cá Nhân Khép Kín (`Sw_music_personal`, nhánh `personal/yt-audio`):**
  - Bật `REQUIRE_AUTH_FOR_MEDIA=true` + `REGISTRATION_INVITE_CODE=<mã-mời-bí-mật>` ở Backend và `requireAuthForPlayback: true`, `youtubeAudioOnly: true`, `enableMvAutoSkip: true`, `allowGuestOnlineSearch: false` trong `playbackProfile.ts`.

---

## 1. Ngân Sách Tài Nguyên Trên VPS 4 GB RAM (`compose.prod.yaml`)

| Dịch vụ | Image | Trần RAM (`mem_limit`) | Trần CPU (`cpus`) | Ghi chú tối ưu |
| :--- | :--- | :--- | :--- | :--- |
| `db` | `postgres:17-alpine` | `1280 MB` | `0.90` | Mạng `internal: true` (không mở cổng `5432`), `shared_buffers=256MB`, `max_connections=40` |
| `api` | `node:24-alpine` (bundle ESM) | `768 MB` | `0.80` | `--max-old-space-size=512`, `PG_POOL_MAX=10`, `ARGON2_MAX_CONCURRENCY=4`, `ulimit -n 65535` |
| `nginx` | `nginx:1.27-alpine` | `256 MB` | `0.30` | `worker_rlimit_nofile 65535`, cache đĩa `/api/artwork-proxy` tối đa `512 MB` (24h), tắt buffering SSE `/api/jam/*/events` |

Tổng trần RAM 3 container là **`~2.30 GB`**, luôn chừa **`~1.70 GB`** cho nhân Linux, OS page cache và swap an toàn.

---

## 2. Chuẩn Bị Máy Chủ & `ulimit -n 65535`

```bash
# 1. Cài Docker Engine + Compose plugin + Certbot trên Ubuntu 24.04
sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg certbot
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"

# 2. Mở giới hạn file descriptors cấp hệ thống cho kết nối SSE Live Jam & Nginx
sudo tee /etc/security/limits.d/99-swmusic.conf >/dev/null <<'EOF'
* soft nofile 65535
* hard nofile 65535
root soft nofile 65535
root hard nofile 65535
EOF
```

---

## 3. Cấp Chứng Chỉ HTTPS Let's Encrypt

Trỏ bản ghi DNS `A` (và `AAAA` nếu dùng IPv6) của tên miền (ví dụ `music.example.com`) về IP VPS, sau đó cấp chứng chỉ trước khi bật container Nginx:

```bash
sudo certbot certonly --standalone -d music.example.com --agree-tos -m admin@example.com --non-interactive

# Cấp quyền đọc thư mục chứng chỉ hoặc đồng bộ sang ./deploy/certs
sudo mkdir -p /opt/swmusic/certs
sudo cp /etc/letsencrypt/live/music.example.com/fullchain.pem /opt/swmusic/certs/fullchain.pem
sudo cp /etc/letsencrypt/live/music.example.com/privkey.pem /opt/swmusic/certs/privkey.pem
sudo chmod 644 /opt/swmusic/certs/fullchain.pem
sudo chmod 600 /opt/swmusic/certs/privkey.pem
```

Thêm hook gia hạn tự động tại `/etc/letsencrypt/renewal-hooks/deploy/swmusic-reload.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
cp /etc/letsencrypt/live/music.example.com/fullchain.pem /opt/swmusic/certs/fullchain.pem
cp /etc/letsencrypt/live/music.example.com/privkey.pem /opt/swmusic/certs/privkey.pem
docker compose --project-directory /opt/swmusic/app --env-file /opt/swmusic/app/.env.prod -f /opt/swmusic/app/compose.prod.yaml exec -T nginx nginx -s reload
```

---

## 4. Cấu Hình `.env.prod` & Khởi Chạy

Tạo tệp `/opt/swmusic/app/.env.prod` (không commit vào Git):

```dotenv
POSTGRES_USER=swmusic_prod
POSTGRES_PASSWORD=THAY_BANG_MAT_KHAU_NGAY_NHIEN_32_KY_TU
POSTGRES_DB=swmusic

DATABASE_URL=postgresql://swmusic_prod:THAY_BANG_MAT_KHAU_NGAY_NHIEN_32_KY_TU@db:5432/swmusic
ALLOW_DOCKER_INTERNAL_DB=true
WEB_ORIGIN=https://music.example.com
TRUSTED_PROXY_CIDRS=127.0.0.1/32,172.16.0.0/12
TLS_CERT_DIR=/opt/swmusic/certs

# Sinh khóa bằng: openssl rand -hex 32
TELEMETRY_HMAC_KEY=THAY_BANG_64_KY_TU_HEX
TELEMETRY_HMAC_KEY_VERSION=1
ANALYTICS_ADMIN_ACCOUNT_IDS=

# YouTube Data API v3 & Cache Postgres (24-168 giờ)
YOUTUBE_DATA_API_KEY=AIza...
YOUTUBE_REGION_CODE=VN
YT_SEARCH_CACHE_TTL_HOURS=168

# --- Tùy chọn theo hồ sơ ---
# Bản 3A Công khai (Sw_music):
REQUIRE_AUTH_FOR_MEDIA=false
REGISTRATION_INVITE_CODE=

# Bản 3P-1 Cá nhân (Sw_music_personal):
# REQUIRE_AUTH_FOR_MEDIA=true
# REGISTRATION_INVITE_CODE=MA_MOI_CA_NHAN_BI_MAT
```

Khởi chạy toàn bộ hệ thống (container `api` tự động chạy `migrate.mjs` trước khi mở cổng `3001`):

```bash
docker compose --env-file .env.prod -f compose.prod.yaml up -d --build
docker compose --env-file .env.prod -f compose.prod.yaml ps
```

Kiểm tra nhanh trạng thái sẵn sàng:

```bash
curl -fsS https://music.example.com/api/ready
# Kỳ vọng: {"database":"ready"}
```

---

## 5. Sao Lưu & Khôi Phục PostgreSQL Định Kỳ

```bash
# Sao lưu nén nhất quán (không cần dừng dịch vụ)
docker compose --env-file .env.prod -f compose.prod.yaml exec -T db \
  pg_dump -U swmusic_prod -Fc swmusic > "/opt/swmusic/backups/swmusic-$(date +%F).dump"
```

Timer nền 15 phút trong `server.ts` tự động dọn phiên hết hạn (`pruneExpiredSessions`), token khôi phục mật khẩu (`pruneExpiredPasswordResets`) và cắt gọn bảng `app.youtube_search_cache` (`pruneYoutubeSearchCache`, trần cứng `5.000` bản ghi) nên ổ đĩa VPS không bị phình theo thời gian.

---

## 6. Quy Trình Đồng Bộ `0 Conflict` Giữa `Sw_music` (3A) và `Sw_music_personal` (3P-1)

Toàn bộ khác biệt hành vi giữa hai bản được cô lập tuyệt đối vào **đúng 2 tệp stub trung tính**:

1. `apps/api/src/adapters/optionalSearchAdapter.ts` (Backend)
2. `apps/web/src/config/playbackProfile.ts` (Frontend)

Quy tắc bất biến để `git merge` luôn đạt **`0` conflict**:

- Trên `develop` và `main` (`Sw_music`): **không chỉnh sửa** 2 tệp stub trên sau khi khởi tạo.
- Trên nhánh `personal/yt-audio` (`Sw_music_personal`): **chỉ ghi đè** nội dung của đúng 2 tệp này.
- Khi cần kéo toàn bộ tính năng/bản vá mới từ `develop` sang `personal/yt-audio`:

```bash
cd /path/to/Sw_music_personal
git checkout personal/yt-audio
git merge develop --no-edit
npm test && npm run build
```
