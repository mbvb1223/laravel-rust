# Bài 10: Feature test, CI, fmt, clippy ✅

**Docs:** [testing.md — Making requests](../../../docs/testing.md#making-requests), [inertia.md — Testing pages](../../../docs/inertia.md#testing-pages), [testing.md — Refreshing the database](../../../docs/testing.md#refreshing-the-database)
**Commit:** `4beeafd` (test), `0913594` (clippy/rustfmt), `4fa7025` (chuyển CI)

## Mục tiêu
- Có feature test cho `/hello/{name}`.
- Có đủ công cụ lint/format trong image, và CI trên GitHub chạy thật.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/tests/hello.rs` (mới) | test trang `Hello` |
| `docker/dev/Dockerfile` | `RUN rustup component add clippy rustfmt` |
| `app/.github/workflows/ci.yml` → `.github/workflows/ci.yml` | chuyển lên gốc repo, chạy trong `app/` |

```rust
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_hello_page_greets_the_name_in_the_url(app: Application) {
    app.get("/hello/Khien")
        .await
        .assert_inertia()
        .component("Hello")
        .equals("name", "Khien");
}
```

```yaml
jobs:
    rust:
        defaults:
            run:
                working-directory: app
        steps:
            - uses: Swatinem/rust-cache@v2
              with:
                  workspaces: app
    frontend:
        defaults:
            run:
                working-directory: app
        steps:
            - uses: actions/setup-node@v7
              with:
                  cache-dependency-path: app/package-lock.json
```

## Kiến thức chính
- **Test:** mỗi `#[laravel::test]` có một `Application` riêng và một DB riêng, tự rollback sau khi chạy (`refresh_database()` trong `src/testing.rs`). `component("Hello")` còn kiểm tra file `pages/Hello.tsx` có tồn tại hay không.
- **Clippy** là linter (giống PHPStan/ESLint). Nó cảnh báo code compile được nhưng viết chưa tốt: `clone()` thừa, `unwrap()` dễ panic…
- **rustfmt** (`cargo fmt`) là formatter (giống Pint/Prettier). App chỉ đổi `max_width = 120` trong `rustfmt.toml`.
- **Khác PHP:**

  | | PHP | Rust |
  |---|---|---|
  | Cài | `composer require --dev` | `rustup component add` |
  | Nằm ở | `vendor/bin` của project | toolchain, dùng chung cả máy |

  Clippy dùng API nội bộ của `rustc`, nên phải khớp đúng phiên bản compiler. Vì vậy nó không phải crate và không khai báo được trong `Cargo.toml`.
- **`rust-toolchain.toml`** (`channel` + `components`) là chỗ gần nhất với `require-dev`. Không dùng trong setup này vì component sẽ được tải lúc chạy vào `/usr/local/rustup`. Thư mục đó không có volume, nên mỗi lần `--rm` lại tải lại, và `channel` phải sửa theo image.
- **CI chưa từng chạy:** GitHub chỉ đọc file thật trong `.github/workflows/` ở gốc repo. Không đọc thư mục con, không theo symlink, reusable workflow cũng không trỏ vào `app/` được.
- `working-directory` chỉ áp dụng cho các bước `run`. Action `uses:` phải được chỉ đường riêng (`workspaces: app`, `cache-dependency-path`).
- GitHub có thể mất vài phút sau khi push mới tạo run. Commit `b7bceca` cố ý thêm dòng trống để thử: CI fail ở bước `cargo fmt --check`.
- Sau bài 14 bạn quyết định không viết test mới nữa, để tập trung vào kiến thức mới. Test cũ vẫn phải pass để CI xanh.

## Lệnh hay dùng
```bash
docker compose exec app cargo test
docker compose exec app cargo test --test hello
docker compose exec app cargo fmt            # sửa format
docker compose exec app cargo fmt --check
docker compose exec app cargo clippy --all-targets -- -D warnings
docker compose exec app npm run types:check
docker compose exec app npm run check
gh run list -L 3
```
