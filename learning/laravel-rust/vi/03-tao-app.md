# Bài 3: Tạo app bằng `laravel new` ✅

**Docs:** [installation.md — Creating your application](../../../docs/installation.md#creating-your-application), [structure.md](../../../docs/structure.md#the-root-directory)
**Commit:** `036f519` (Init app)

## Mục tiêu
- Có app Laravel for Rust trong thư mục `app/`, được tạo bên trong container.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/` | toàn bộ khung app do `laravel new` sinh ra |

Thư mục quan trọng:

| Đường dẫn | Vai trò | Tương đương PHP |
|---|---|---|
| `src/app.rs` | cấu hình app: migrations, auth, routing, middleware | `bootstrap/app.php` |
| `src/routes/web.rs`, `api.rs` | khai báo route | `routes/web.php` |
| `src/http/handlers/` | handler | `app/Http/Controllers` |
| `src/models/` | model, policy, factory | `app/Models` |
| `database/migrations/` | migration viết bằng Rust | `database/migrations` |
| `database/seeders/mod.rs` | seeder | `database/seeders` |
| `resources/js/pages/` | trang React của Inertia | `resources/js/Pages` |
| `tests/` | feature test | `tests/Feature` |
| `.env` | cấu hình local (không commit) | `.env` |

## Kiến thức chính
- `laravel new` làm 4 việc: tải khung app, tạo `.env` cùng `APP_KEY`, chạy `npm install`, compile app.
- Lần đầu chạy rất lâu vì phải tải và compile toàn bộ crate. [Bài 5](05-cache-cargo.md) xử lý chuyện này.
- App có sẵn `AGENTS.md` và `.agents/skills/`: hướng dẫn cho AI, và cũng là tóm tắt quy ước của framework.
- Migration là file `.rs` được compile vào binary (`build.rs` + `laravel::db::migrations!`), không đọc lúc chạy như bên PHP.

## Lệnh hay dùng
```bash
docker compose run --rm --no-deps -w /workspace app laravel new app --rust
ls app
grep -E 'APP_KEY|DATABASE_URL' app/.env
```
