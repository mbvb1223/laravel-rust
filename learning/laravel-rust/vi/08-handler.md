# Bài 8: Handler ✅

**Docs:** [handlers.md — Basic handlers](../../../docs/handlers.md#basic-handlers), [handlers.md — Handlers and routes](../../../docs/handlers.md#handlers-and-routes)
**Commit:** `0ad8b6a`

## Mục tiêu
- Chuyển closure ở bài 7 thành handler `hello::show` trong `src/http/handlers/`.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/http/handlers/hello.rs` (mới) | hàm `show` |
| `app/src/http/handlers/mod.rs` | `pub mod hello;` |
| `app/src/routes/web.rs` | `route.get("/hello/{name}", hello::show);` |

```rust
use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> String {
    format!("Hello {name}")
}
```

## Kiến thức chính
- **Handler là controller**, nhưng không dùng class: mỗi module chứa các hàm `async` riêng lẻ.

  | Laravel PHP | Laravel for Rust |
  |---|---|
  | `PostController.php` | `src/http/handlers/posts.rs` |
  | method `index` của class | `pub async fn index` |
  | `[PostController::class, 'index']` | `posts::index` |
  | `StorePostRequest` (FormRequest) | struct `#[laravel::input]` + `Valid<T>` |
  | `redirect()->route('posts.index')` | `redirect!(index)` |

- **Dependency nằm ở tham số hàm (extractor):** `Params`, `Valid`, `Authenticated<User>`, model… Không có `$this` và không có state chung giữa các action.
- **Kiểu trả về được kiểm tra lúc compile:** trả sai kiểu thì không build được.
- **`mod.rs` bắt buộc phải khai báo:** Rust chỉ compile những module được khai báo bằng `pub mod`.
- Quy ước của app: mỗi resource một module, action đặt tên theo CRUD (`index/show/create/store/edit/update/destroy`).

## Lệnh hay dùng
```bash
docker compose exec app laravel route:list   # GET|HEAD /hello/{name}  hello::show
curl http://localhost:8686/hello/Khien
```
