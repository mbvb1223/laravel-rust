# Bài 23: Tự viết middleware

**Docs:** [middleware.md — Defining middleware](../../../docs/middleware.md#defining-middleware), [middleware.md — Middleware and responses](../../../docs/middleware.md#middleware-and-responses), [middleware.md — Middleware arguments](../../../docs/middleware.md#middleware-arguments), [middleware.md — Middleware groups](../../../docs/middleware.md#middleware-groups), [middleware.md — Ordering](../../../docs/middleware.md#ordering), [middleware.md — Laravel's default middleware](../../../docs/middleware.md#laravels-default-middleware), [logging.md — Writing log messages](../../../docs/logging.md#writing-log-messages)

## Mục tiêu
- Hiểu `example_middleware` có sẵn trong app làm gì.
- Viết `add_server_timing`: mọi trang web trả về header `server-timing` cho biết server xử lý mất bao lâu.
- Viết `log_user`: ghi log user nào vừa vào trang cần đăng nhập, chỉ gắn vào nhóm route `Authenticate`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| class có method `handle($request, Closure $next)` | hàm `async` có `#[middleware]`, nhận `request: Request, next: Next` |
| `$next($request)` | `next.run(request).await` |
| `abort(403)` | `laravel::abort!(403)` |
| `bootstrap/app.php` → `$middleware->web(append: ...)` | `src/app.rs` → `middleware.web(\|web\| { web.append(...); })` |
| `Route::middleware(['auth', 'log'])` | `route.middleware((Authenticate, log_user))` |
| `Log::info('...', [...])` | `tracing::info!(field = value, "...")` |

- **Trước và sau handler:** code đặt trước `next.run(request)` chạy trước handler, code đặt sau chạy khi đã có response. Giống `$response = $next($request)` bên PHP.
- **Middleware nhận được extractor như handler** (`Auth<User>`, service, config…). Đặt chúng **trước** `request`.
- **Thứ tự chạy:** global → nhóm `web`/`api` → middleware của group route → middleware gắn trực tiếp vào route. Response quay ra theo thứ tự ngược lại.
- **Global middleware chạy trước khi session bắt đầu**, nên không đọc được user hay session. Middleware cần user phải đặt trong nhóm `web` hoặc gắn vào route.
- Kiểu trả về: middleware không bao giờ lỗi thì trả `Response`. Middleware có thể dừng request (`abort!`, `?`) thì trả `laravel::Result<Response>`.

## Các bước
### 1. Đọc middleware có sẵn
`app/src/http/middleware/mod.rs`
```rust
#[middleware]
pub async fn example_middleware(request: Request, next: Next) -> Response {
    next.run(request).await
}
```
`app/src/app.rs`
```rust
.with_middleware(|middleware, _| {
    middleware.web(|web| {
        web.append(inertia::middleware(HandleInertiaRequests))
            .append(example_middleware);
    });
})
```
- `example_middleware` không làm gì, chỉ chuyển request đi tiếp. Nó được thêm vào cuối nhóm `web`, nên chạy cho mọi route trong `web.rs`, sau `StartSession` và middleware Inertia.
- Nhóm `web` mặc định đã có `EncryptCookies`, `StartSession`, `PreventRequestForgery` (CSRF). Xem bảng ở [Laravel's default middleware](../../../docs/middleware.md#laravels-default-middleware).

### 2. Middleware đo thời gian xử lý
`app/src/http/middleware/server_timing.rs` (mới)
```rust
use std::time::Instant;

use laravel::http::{Next, Request, Response, middleware};

#[middleware]
pub async fn add_server_timing(request: Request, next: Next) -> Response {
    let started = Instant::now();

    let response = next.run(request).await;

    response.with_header("server-timing", format!("app;dur={}", started.elapsed().as_millis()))
}
```

### 3. Middleware ghi log user
`app/src/http/middleware/request_logging.rs` (mới)
```rust
use laravel::auth::Auth;
use laravel::http::{Next, Request, Response, middleware};

use crate::models::User;

#[middleware]
pub async fn log_user(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if let Some(user) = auth.user().await? {
        tracing::info!(user.id = user.id, path = request.path(), "Handling request");
    }

    Ok(next.run(request).await)
}
```
- `tracing` đã có sẵn trong `Cargo.toml`. Log mặc định ra stderr (`LOG_CHANNEL=stderr` trong `.env`), nên xem được bằng `docker compose logs`.

### 4. Khai báo module, bỏ `example_middleware`
`app/src/http/middleware/mod.rs` (sửa, thay toàn bộ)
```rust
mod handle_inertia_requests;
mod request_logging;
mod server_timing;

pub use handle_inertia_requests::HandleInertiaRequests;
pub use request_logging::log_user;
pub use server_timing::add_server_timing;
```
- Đặt tên file khác tên hàm (`request_logging.rs` chứa `log_user`): `#[middleware]` còn sinh ra một type cùng tên hàm (dùng cho `without_middleware::<log_user>()`), nên module trùng tên hàm dễ bị xung đột tên.

### 5. Đăng ký `add_server_timing` vào nhóm `web`
`app/src/app.rs` (sửa)
```rust
use crate::http::middleware::{HandleInertiaRequests, add_server_timing};

// ...
        .with_middleware(|middleware, _| {
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests))
                    .append(add_server_timing);
            });
        })
```

### 6. Gắn `log_user` vào nhóm route cần đăng nhập
`app/src/routes/web.rs` (sửa)
```rust
use crate::http::middleware::log_user;

// ...
    route.middleware((Authenticate, log_user)).group(|route| {
        route.get("/posts/create", posts::create);
        // ... các route còn lại của nhóm giữ nguyên
    });
```
- Truyền tuple thì middleware chạy theo đúng thứ tự viết. `Authenticate` đứng trước, nên khi tới `log_user` thì chắc chắn đã có user.

## Kiểm tra
```bash
curl -sI http://localhost:8686/posts | grep -i server-timing
docker compose logs -f app | grep "Handling request"
```
- `curl` in ra dòng kiểu `server-timing: app;dur=3`.
- Trên trình duyệt: DevTools → Network → chọn request `/posts` → tab Timing, phần "Server Timing" có mục `app`.
- Đăng nhập rồi mở `/posts/create`: terminal đang chạy `logs -f` hiện dòng `Handling request` kèm `user.id` và `path`. Mở `/posts` (không nằm trong nhóm) thì không có dòng nào.

## Lưu ý
- Nếu đăng ký `log_user` làm global middleware (`middleware.append(log_user)` ngay trong `with_middleware`, không nằm trong `web`), nó chạy trước `StartSession`, nên `auth.user()` luôn là `None`.
- **Middleware có tham số:** đặt tham số sau `next`, và truyền giá trị khi gắn vào route, ví dụ `.middleware(ensure_role(Role::Admin))`. Xem [middleware.md — Middleware parameters](../../../docs/middleware.md#middleware-parameters).
- Muốn một route bỏ qua một middleware của nhóm: `.without_middleware::<log_user>()`.
- Middleware không tự đọc body của request. Cần đọc form hay JSON thì xem [requests.md — Input in middleware](../../../docs/requests.md#input-in-middleware).
