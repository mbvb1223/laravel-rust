# Bài 5: Cache Cargo bằng volume ✅

**Docs:** [development.md — The shared build cache](../../../docs/development.md#the-shared-build-cache), [development.md — Managing Cargo build artifacts](../../../docs/development.md#managing-cargo-build-artifacts-and-disk-space)
**Commit:** `662fc2d`

## Mục tiêu
- `docker compose run --rm …` không phải tải lại crate và compile lại từ đầu mỗi lần.

## Đã làm
| File | Thay đổi |
|---|---|
| `docker-compose.yml` | thêm volume `cargo-registry` và `cargo-build` cho service `app` |

```yaml
  app:
    volumes:
      - .:/workspace
      - cargo-registry:/usr/local/cargo/registry
      - cargo-build:/usr/local/cargo/build

volumes:
  cargo-registry:
  cargo-build:
  postgres:
```

| Volume | Path trong container | Chứa gì |
|---|---|---|
| `cargo-registry` | `/usr/local/cargo/registry` | mã nguồn crate đã tải về |
| `cargo-build` | `/usr/local/cargo/build` | kết quả compile trung gian |

## Kiến thức chính
- **Vì sao chậm:** hai thư mục trên nằm trong filesystem của container. `--rm` xoá container sau mỗi lệnh, nên mất luôn cả hai.
- **Kết quả build không nằm trong `app/target`:** `app/.cargo/config.toml` đặt
  ```toml
  [build]
  build-dir = "{cargo-cache-home}/build/laravel-rust"
  ```
  Vì vậy file trung gian nằm trong `$CARGO_HOME/build/…` (`/usr/local/cargo/build`), dùng chung cho các app trên cùng máy.
- Tương đương bên PHP: giống cache `vendor/` của Composer, nhưng ở đây còn cache cả kết quả compile.
- Lần build đầu sau khi thêm volume vẫn chậm, vì phải lấp đầy cache. Từ lần thứ hai thì gần như tức thì.

## Lệnh hay dùng
```bash
time docker compose run --rm app laravel route:list   # chạy 2 lần để so sánh
docker volume ls | grep laravel-rust
docker volume rm laravel-rust_cargo-build              # xoá cache build khi cần dọn dung lượng
```
