# Bài 4: Nối app vào Postgres, chạy migrate ✅

**Docs:** [configuration.md — Environment configuration](../../../docs/configuration.md#environment-configuration), [migrations.md — Running migrations](../../../docs/migrations.md#running-migrations)
**Commit:** không có. `app/.env` nằm trong `.gitignore`.

## Mục tiêu
- App trong container kết nối được Postgres, `laravel migrate` tạo được các bảng mặc định.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/.env` | `DATABASE_URL` trỏ tới host `postgres` |

```ini
DATABASE_URL=postgres://postgres:postgres@postgres/laravel
```

## Kiến thức chính
- **`127.0.0.1` trong container là chính container đó**, không phải máy của bạn hay Postgres. Trong mạng của compose, mỗi service có hostname trùng tên service, nên Postgres là `postgres`.
- **Sửa `.env` hay đặt trong compose?** Biến môi trường của process được ưu tiên hơn `.env` ([configuration.md](../../../docs/configuration.md#environment-configuration)). Hai cách đều chạy được:

  | Cách | Ưu | Nhược |
  |---|---|---|
  | `environment:` trong compose | được commit, ai clone về cũng chạy được | cấu hình nằm ở hai nơi |
  | sửa `app/.env` (đã chọn) | mọi cấu hình nằm một chỗ | `.env` không được commit, người khác phải tự sửa |

- Migrate lần đầu tạo 9 bảng: `users`, `sessions`, `cache`, `jobs`, … Session và queue mặc định dùng DB.
- Mật khẩu `postgres:postgres` lấy từ `POSTGRES_PASSWORD` ở [bài 1](01-docker-postgres.md).

## Lệnh hay dùng
```bash
docker compose exec app laravel migrate
docker compose exec app laravel migrate:status
docker compose exec postgres psql -U postgres -d laravel -c '\dt'
```
