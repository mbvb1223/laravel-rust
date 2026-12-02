# Bài 36: Deploy bằng image production

**Docs:** [deployment.md — Building for production](../../../docs/deployment.md#building-for-production), [What goes on the server](../../../docs/deployment.md#what-goes-on-the-server), [Environment configuration](../../../docs/deployment.md#environment-configuration), [Running the server](../../../docs/deployment.md#running-the-server), [Health checks](../../../docs/deployment.md#health-checks), [Running migrations](../../../docs/deployment.md#running-migrations), [Queue workers and the scheduler](../../../docs/deployment.md#queue-workers-and-the-scheduler), [Behind a load balancer](../../../docs/deployment.md#behind-a-load-balancer), [logging.md — Formats](../../../docs/logging.md#formats), [scheduling.md — Running the scheduler locally](../../../docs/scheduling.md#running-the-scheduler-locally)

## Mục tiêu
- Build image production gồm binary release, asset đã build và `resources/views`. Image không có Rust, Node hay mã nguồn.
- Chạy thử trên máy bằng `docker-compose.prod.yml` riêng: `web`, `worker`, `scheduler` và một Postgres riêng. Mở được app ở http://localhost:8787 và `/up` trả `200`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| Image cần PHP-FPM + nginx + mã nguồn + `vendor/` | Image chỉ cần **một binary** + `public/`, `resources/views/`, `storage/` |
| `php artisan serve` / FPM | `./app` (chạy binary không kèm tham số là serve) |
| `php artisan migrate --force` | `./app migrate --force` (migration đã compile sẵn trong binary) |
| `php artisan queue:work` | `./app queue:work` |
| cron `php artisan schedule:run` | cron `./app schedule:run` (hoặc `schedule:work`) |
| `php artisan key:generate --show` | `laravel key:generate --show` |

- **Image dev khác image production:** image dev (`docker/dev`) có Rust, Node, Laravel CLI và chạy `laravel dev`. Image production dùng multi-stage build: stage Node build asset, stage Rust build binary, stage cuối chỉ copy kết quả vào `debian:trixie-slim`.
- **Release build:** `cargo build --release` chạy lâu hơn nhiều nhưng binary chạy nhanh hơn hẳn. Luôn deploy bản release. Tên binary lấy theo tên package trong `Cargo.toml`, ở đây là `app`.
- **Biến env bắt buộc:** `APP_ENV=production`, `APP_DEBUG=false`, `APP_KEY` (khác với key ở máy dev), `APP_URL`, `DATABASE_URL`. Trong container còn cần `SERVER_HOST=0.0.0.0`.
- **`APP_DEBUG=false` là bắt buộc:** nếu bật, trang lỗi 500 sẽ hiện chi tiết lỗi và request cho bất kỳ ai xem.
- **Mỗi lần deploy, restart cả server lẫn worker:** worker chạy đúng code của binary mà nó được build cùng.

## Các bước

### 1. Loại file thừa khỏi build context
`app/.dockerignore` (mới)
```gitignore
.env
node_modules
target
public/build
public/hot
bootstrap/ssr
storage
```
- **`public/hot` bắt buộc phải loại.** File này do Vite dev tạo ra. Nếu nó lọt vào image, app sẽ tưởng Vite dev server đang chạy và trang sẽ trắng.
- Loại `.env` để không đưa secret ở máy dev vào image.

### 2. Dockerfile multi-stage
`docker/prod/Dockerfile` (mới)
```dockerfile
FROM node:24-trixie-slim AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM rust:1-trixie AS binary
WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/build \
    cargo build --release --locked

FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home app
WORKDIR /app
COPY --from=binary /app/target/release/app ./app
COPY --from=assets /app/public ./public
COPY resources/views ./resources/views
RUN mkdir -p storage/app storage/logs && chown -R app:app storage
USER app
ENV APP_ENV=production \
    APP_DEBUG=false \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    LOG_FORMAT=json
EXPOSE 8000
HEALTHCHECK CMD curl -fsS http://127.0.0.1:8000/up || exit 1
CMD ["./app"]
```
- Stage `assets` chỉ cần Node. CI cũng build asset bằng Node như vậy (job `frontend`).
- Hai cache mount giữ crate đã tải và kết quả compile trung gian giữa các lần build. `app/.cargo/config.toml` đặt `build-dir` trong `{cargo-cache-home}/build`, tức là `/usr/local/cargo/build`. Đây cũng là thư mục mà image dev mount volume `cargo-build`. Binary cuối cùng vẫn nằm ở `target/release/app`.
- `--locked` bắt build dùng đúng phiên bản trong `Cargo.lock`.
- Chạy binary từ thư mục chứa `public/`, `resources/`, `storage/` (`WORKDIR /app`). Nếu không làm vậy thì phải đặt `APP_BASE_PATH`.
- Chạy bằng user `app` chứ không chạy bằng root. Thư mục `storage/` được chown cho user này để nó ghi được.

### 3. File env của production
Sinh một key mới, khác với key ở máy dev:
```bash
docker compose exec app laravel key:generate --show
```
`docker/prod/app.env` (mới, **không commit**)
```ini
APP_NAME=Laravel
APP_KEY=base64:...dán key vừa sinh...
APP_URL=http://localhost:8787
DB_CONNECTION=postgres
DATABASE_URL=postgres://postgres:secret@db/laravel
SESSION_DRIVER=database
CACHE_STORE=database
QUEUE_CONNECTION=database
FILESYSTEM_DISK=local
MAIL_MAILER=log
```
`.gitignore` ở thư mục gốc repo (sửa): thêm
```gitignore
docker/prod/app.env
```
- Không có `.env`, Laravel dùng giá trị mặc định, ví dụ cache sẽ là `memory`. Vì vậy phải đặt rõ `CACHE_STORE`, `SESSION_DRIVER`, `QUEUE_CONNECTION` bằng `database` để web và worker dùng chung dữ liệu.

### 4. Compose để chạy thử
`docker-compose.prod.yml` (mới, ở thư mục gốc repo)
```yaml
name: laravel-rust-prod

services:
  web:
    build:
      context: app
      dockerfile: ../docker/prod/Dockerfile
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    ports:
      - "8787:8000"
    volumes:
      - storage:/app/storage
    depends_on:
      - db

  worker:
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    command: ["./app", "queue:work"]
    volumes:
      - storage:/app/storage
    depends_on:
      - db

  scheduler:
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    command: ["./app", "schedule:work"]
    depends_on:
      - db

  db:
    image: postgres:18-alpine
    environment:
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: laravel
    volumes:
      - pgdata:/var/lib/postgresql

volumes:
  storage:
  pgdata:
```
- `name: laravel-rust-prod` tách project này khỏi môi trường dev (`laravel-rust`). Container, network và volume của hai bên không đụng nhau.
- Chỉ service `web` có `build`. `worker` và `scheduler` dùng lại image tag `laravel-rust-app:prod`, nên phải build trước khi `up`.
- Volume `storage` giữ file upload (bài 27) qua các lần tạo lại container.
- Mật khẩu `secret` để thẳng trong file chỉ chấp nhận được khi chạy thử trên máy. Production thật dùng database managed và secret của nền tảng.

### 5. Build, migrate, chạy
```bash
docker compose -f docker-compose.prod.yml build web
docker compose -f docker-compose.prod.yml up -d db
docker compose -f docker-compose.prod.yml run --rm web ./app migrate --force
docker compose -f docker-compose.prod.yml up -d
```
- Lần build đầu mất vài phút vì phải compile release từ đầu. Các lần sau nhanh hơn nhờ cache mount.
- Ở production, `migrate` hỏi xác nhận trước khi chạy, nên trong script deploy phải thêm `--force`. Nếu deploy lên nhiều server, chỉ chạy `migrate` trên **một** server.

## Kiểm tra
```bash
docker images laravel-rust-app:prod
curl -i http://localhost:8787/up
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs web | head
```
- `/up` trả `200`. `ps` hiện `web` ở trạng thái `healthy` sau khoảng 30 giây.
- Image production chỉ khoảng 100–200 MB, so với vài GB của image dev.
- Log có dạng JSON, mỗi dòng một object (`LOG_FORMAT=json`), tiện cho các hệ thống gom log.
- Mở http://localhost:8787/register, tạo tài khoản rồi tạo bài. DB production đang trống, không có seed.
- Dọn dẹp: `docker compose -f docker-compose.prod.yml down -v`. Cờ `-v` xoá luôn volume DB production.

## Lưu ý
- Nếu container báo `error while loading shared libraries: libssl...`, nghĩa là binary link động tới OpenSSL. Khi đó thêm `libssl3t64` vào `apt-get install`. Docs chưa nói rõ runtime cần thư viện hệ thống nào. Có thể kiểm tra bằng `docker compose -f docker-compose.prod.yml run --rm web ldd ./app`.
- Đứng sau load balancer hoặc proxy HTTPS thì cấu hình `middleware.trust_proxies([...])` trong `src/app.rs`, để `request.ip()` trả đúng IP client và URL sinh ra dùng `https://`.
- Docs hướng dẫn chạy scheduler bằng cron (`* * * * * ./app schedule:run`). `schedule:work` chỉ được nhắc tới cho môi trường local. Docs chưa nói rõ cách làm trong container, ở đây dùng `schedule:work` cho đơn giản.
- Thư mục `storage/` cục bộ chỉ thuộc về một server. Nhiều nền tảng còn xoá nó mỗi lần deploy. Production nên lưu file upload trên disk S3 ([filesystem.md](../../../docs/filesystem.md#s3-compatible-disks)).
- Dùng SSR của Inertia thì build bằng `npm run build:ssr`, copy thêm `bootstrap/ssr/`, đặt `INERTIA_SSR=true`, và image runtime phải có Node.
- Không muốn tự quản lý server thì dùng Laravel Cloud: build command là `cargo build --release` + `npm ci && npm run build`, deploy command là `app migrate --force`.
