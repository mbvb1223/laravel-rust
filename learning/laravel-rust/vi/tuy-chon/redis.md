# Tuỳ chọn: Redis

**Docs:** [redis.md — Introduction](../../../../docs/redis.md#introduction), [redis.md — Configuration](../../../../docs/redis.md#configuration), [redis.md — Running commands](../../../../docs/redis.md#running-commands), [cache.md — The Redis store](../../../../docs/cache.md#the-redis-store), [session.md — Redis sessions](../../../../docs/session.md#redis-sessions), [queues.md — Redis](../../../../docs/queues.md#redis)

## Mục tiêu
- Thêm service Redis vào Docker Compose.
- Đếm lượt xem mỗi bài bằng `INCR`, hiện trên trang chi tiết.
- Chuyển cache, session và queue từ Postgres sang Redis.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `Redis::incr("post:{$id}:views")` | `redis::incr(format!("post:{id}:views"), 1).await?` |
| `Redis::get('name')` | `redis::get("name").await?` (trả `Option<String>`) |
| `CACHE_STORE=redis` | Giống hệt, cần Cargo feature `redis` |

- App đã bật feature `redis` sẵn trong `Cargo.toml`, nên không phải build lại vì thiếu feature.
- Mỗi helper trả về một kiểu Rust cụ thể: `incr` trả `isize`, `get` trả `Option<String>`, `exists` trả `bool`.
- Laravel chỉ kết nối Redis khi chạy lệnh đầu tiên. Cấu hình sai thì lúc chạy lệnh mới báo lỗi, chứ không báo lúc khởi động.

## Các bước
### 1. Service Redis
`docker-compose.yml` (sửa)
```yaml
services:
  app:
    # ...
    depends_on:
      - postgres
      - redis

  redis:
    image: redis:8-alpine
    ports:
      - "6379:6379"
```
```bash
docker compose up -d
```

`app/.env` (sửa)
```ini
REDIS_URL=redis://redis:6379
```
- Trong mạng của compose, hostname của Redis là tên service `redis`, giống Postgres ở bài 4.

### 2. Đếm lượt xem
`app/src/http/handlers/posts.rs` (sửa, trong `show`)
```rust
use laravel::redis;

let views = redis::incr(format!("post:{}:views", post.id), 1).await?;

// thêm `views` vào props! của trang Posts/Show
```

`app/resources/js/pages/Posts/Show.tsx` (sửa): thêm `views: number` vào `Props` và hiện `{views} lượt xem`.

### 3. Chuyển cache, session, queue sang Redis
`app/.env` (sửa)
```ini
CACHE_STORE=redis
SESSION_DRIVER=redis
QUEUE_CONNECTION=redis
```
- `nodemon` theo dõi `.env`, nên server và queue worker tự khởi động lại.
- Cache dùng DB 1 (`REDIS_CACHE_DB`), dữ liệu khác dùng DB 0 (`REDIS_DB`). Xoá cache không làm mất session hay bộ đếm.

## Kiểm tra
```bash
docker compose exec redis redis-cli get post:1:views
docker compose exec redis redis-cli keys '*'
docker compose exec redis redis-cli -n 1 keys '*'
```
- F5 trang `/posts/1` vài lần, số lượt xem tăng lên. `redis-cli get post:1:views` trả về đúng số đó.
- Sau khi đổi `SESSION_DRIVER`, mọi người bị đăng xuất vì session cũ nằm trong Postgres. Đăng nhập lại thì `keys '*'` thấy key session.
- Tạo một comment để có job (ví dụ notification ở bài 30): job chạy qua Redis, bảng `jobs` trong Postgres không có dòng mới.

## Lưu ý
- Key bạn tự đặt và key của queue không có prefix. Nếu dev và staging dùng chung một Redis server, mỗi môi trường phải dùng `REDIS_DB` và `REDIS_CACHE_DB` riêng.
- Muốn quay lại Postgres thì trả 3 biến ở bước 3 về `database`. Bộ đếm lượt xem vẫn nằm trong Redis.
- Giá trị trong Redis đều là chuỗi. Muốn lưu struct thì tự `serde_json::to_string` khi ghi và `from_str` khi đọc ([Running commands](../../../../docs/redis.md#running-commands)).
