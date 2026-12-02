# Bài 1: Postgres bằng Docker Compose ✅

**Docs:** [installation.md — Databases and migrations](../../../docs/installation.md#databases-and-migrations)
**Commit:** `3fa2fff` (Setup Docker)

## Mục tiêu
- Có một database Postgres chạy bằng `docker compose up -d`, chưa cần app.

## Đã làm
| File | Thay đổi |
|---|---|
| `docker-compose.yml` | service `postgres` (image `postgres:18-alpine`), volume `postgres` |

```yaml
services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: laravel
    ports:
      - "5432:5432"
    volumes:
      - postgres:/var/lib/postgresql

volumes:
  postgres:
```

## Kiến thức chính
- **Chỉ database là service bắt buộc.** Session và queue mặc định lưu trong DB, cache mặc định nằm trong memory, nên Redis chỉ là tuỳ chọn.
- **Postgres 18 đổi chỗ lưu dữ liệu:** volume mount vào `/var/lib/postgresql`, không phải `/var/lib/postgresql/data` như nhiều tutorial cũ.
- `POSTGRES_DB: laravel` tạo sẵn database `laravel` ở lần chạy đầu tiên. User mặc định là `postgres`.
- Volume `postgres` giữ dữ liệu khi container bị xoá. Chỉ `docker compose down -v` mới xoá dữ liệu.
- Cách học đã chọn: làm từng bước nhỏ, mỗi bước chỉ thêm đúng một thứ.

## Lệnh hay dùng
```bash
docker compose up -d
docker compose ps                                        # postgres: Up
docker compose exec postgres psql -U postgres -c '\l'    # thấy database "laravel"
docker compose exec postgres psql -U postgres -d laravel # mở psql
```
