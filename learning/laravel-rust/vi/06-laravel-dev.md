# Bài 6: Chạy `laravel dev` trong container ✅

**Docs:** [development.md — Running your application locally](../../../docs/development.md#running-your-application-locally)
**Commit:** `662fc2d`

## Mục tiêu
- Chạy `docker compose up -d` là app chạy ở http://localhost:8686, có hot reload cho cả Rust lẫn React.

## Đã làm
| File | Thay đổi |
|---|---|
| `docker-compose.yml` | `working_dir: /workspace/app`, `command: laravel dev`, `ports`, `depends_on` |
| `app/.env` | `SERVER_HOST=0.0.0.0`, `APP_URL=http://localhost:8686` |
| `app/vite.config.ts` | Vite listen `0.0.0.0`, HMR trỏ về `localhost` |

```yaml
  app:
    working_dir: /workspace/app
    command: laravel dev
    ports:
      - "8686:8000"
      - "5173:5173"
    depends_on:
      - postgres
```

```ts
server: {
    host: '0.0.0.0',
    hmr: { host: 'localhost' },
},
```

## Kiến thức chính
- **`laravel dev` chạy 3 tiến trình cùng lúc**, tương đương `npm run dev`:

  | Tiến trình | Lệnh thật | Việc nó làm |
  |---|---|---|
  | server | `nodemon … cargo run` | web server ở `:8000`, tự build lại khi sửa `src/`, `Cargo.toml`, `.env` |
  | queue | `nodemon … cargo run -- queue:work` | worker xử lý job |
  | vite | `vp dev` | frontend ở `:5173`, hot reload |

  Giống `composer run dev` bên PHP (`artisan serve` + `queue:listen` + `vite`).
- **Vì sao phải dùng `0.0.0.0`:** server và Vite mặc định chỉ nghe `127.0.0.1` trong container, nên từ máy bạn không vào được. Cần `SERVER_HOST=0.0.0.0` cho server, `host: '0.0.0.0'` cho Vite.
- **`hmr.host: 'localhost'`:** URL ghi vào `public/hot` phải là địa chỉ trình duyệt dùng được (`localhost:5173`), không phải `0.0.0.0`.
- **Port 5173 để làm gì:**
  1. Trình duyệt gọi `localhost:8686`, server Rust trả về HTML.
  2. HTML có `<script src="http://localhost:5173/resources/js/app.tsx">`.
  3. Trình duyệt tải JS/CSS từ `:5173` và mở websocket HMR.

  Production không cần 5173: `npm run build` sinh file tĩnh vào `public/build/`, server Rust tự serve.
- `working_dir: /workspace/app` giúp gọi thẳng `docker compose exec app laravel migrate`, không cần `cd app`.
- Đổi port host sang 8686 thì phải sửa `APP_URL` theo.

## Lệnh hay dùng
```bash
docker compose up -d
docker compose logs -f app
docker compose restart app
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8686
```
