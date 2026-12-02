# Bài 26: Xử lý lỗi và logging

**Docs:** [errors.md — Returning errors](../../../docs/errors.md#returning-errors), [errors.md — Errors with their own status](../../../docs/errors.md#errors-with-their-own-status), [errors.md — HTTP errors](../../../docs/errors.md#http-errors), [errors.md — Failures and expected outcomes](../../../docs/errors.md#failures-and-expected-outcomes), [errors.md — Error pages](../../../docs/errors.md#error-pages), [errors.md — Debug mode](../../../docs/errors.md#debug-mode), [logging.md — Writing log messages](../../../docs/logging.md#writing-log-messages), [logging.md — Structured fields](../../../docs/logging.md#structured-fields), [logging.md — Channels](../../../docs/logging.md#channels)

## Mục tiêu
- Hiểu một lỗi đi từ handler (`?`) đến trang lỗi như thế nào, và lúc nào nó được ghi log
- Tự trả lỗi bằng `abort!` và bằng một error type riêng có HTTP status
- Trang `Error.tsx` thân thiện hơn; ghi log có cấu trúc khi tạo/xoá bài và đọc log trong Docker

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `throw new Exception(...)` | `return Err(laravel::Error::msg("..."))` hoặc `?` trên bất kỳ `std::error::Error` |
| `abort(404)` | `laravel::abort!(404)` (macro, return ngay) |
| `abort_if($cond, 403)` | `laravel::abort_if(cond, 403)?` |
| `$model ?? abort(404)` | `User::find(id).await?.or_abort(404)?` |
| Exception class + `render()` trả status | `#[derive(thiserror::Error, Status)]` + `#[status(409)]` |
| `report($e)` | `laravel::report(error)` |
| `Log::info('Post created', ['post_id' => 1])` | `tracing::info!(post.id = 1, "Post created")` |
| `storage/logs/laravel.log` | mặc định ghi ra **stderr**; bật kênh `daily` để có file trong `storage/logs` |

- **Lỗi là giá trị, không phải exception:** handler trả `laravel::Result<T>`; `?` chuyển mọi error thành `laravel::Error`. Không có status riêng thì là `500`.
- **Failure vs expected outcome:** `5xx` là *failure* — được ghi log ở mức `error`, và message bị giấu ("Server Error") khi `APP_DEBUG=false`. `4xx` (`404`, `403`, `422`…) là *expected outcome* — không ghi log.
- **`ModelNotFound` mang sẵn status `404`:** đó là lý do route model binding `/posts/999999` ra 404 mà bạn không viết dòng nào.
- **`.context("...")` / `.with_context(|| ...)`:** gắn thêm mô tả cho log (ví dụ `post 42 can't be loaded: ...`) mà vẫn giữ nguyên status gốc. Context chỉ dành cho dev, người dùng không thấy.
- **Panic không làm sập server:** Laravel bắt panic, log file:line, trả `500`. Nhưng chỉ dùng panic cho bug; lỗi lường trước được thì trả `Result`.

## Các bước
### 1. Quan sát các lỗi đã có sẵn
Không sửa code, chỉ thử:
- http://localhost:8686/posts/999999 → `404` (route model binding không tìm thấy bài).
- Đăng xuất rồi vào http://localhost:8686/posts/create → bị chuyển sang `/login` (middleware `Authenticate`).
- Đăng nhập bằng user A, xoá bài của user B (sửa URL hoặc dùng curl như bài 16) → `403` (policy).
- Gửi form tạo bài để trống → trình duyệt được redirect về form kèm lỗi validation; client JSON thì nhận `422`.

### 2. Lỗi 500 và debug mode
Tạo một route **tạm** luôn lỗi.

`app/src/http/handlers/hello.rs` (sửa) — thêm:
```rust
pub async fn boom() -> laravel::Result<String> {
    Err(laravel::Error::msg("the boom route always fails"))
}
```

`app/src/routes/web.rs` (sửa) — thêm cạnh route `/hello/{name}`:
```rust
route.get("/boom", hello::boom);
```

- Mở http://localhost:8686/boom: vì `.env` có `APP_DEBUG=true`, bạn thấy **debug page** với message, vị trí `hello.rs:..`, chuỗi nguyên nhân và request.
- Xem log: `docker compose logs app --since 1m | grep boom` → một dòng `ERROR request{... path=/boom ...}: laravel::errors: the boom route always fails type=... location=src/http/handlers/hello.rs:..`.
- Đổi `APP_DEBUG=false` trong `app/.env`, chờ server tự restart (nodemon theo dõi `.env`), mở lại `/boom` → chỉ thấy trang `500` với "Server Error". Message nội bộ không lộ ra.
- Đổi lại `APP_DEBUG=true`. Giữ route `/boom` đến hết bước 6 rồi xoá cả handler lẫn route.

### 3. `abort!` trong handler
`app/src/http/handlers/hello.rs` (sửa) — `show` giờ trả `Result` để có thể dừng sớm:
```rust
pub async fn show(Params(name): Params<String>) -> laravel::Result<Page> {
    if name == "admin" {
        laravel::abort!(404);
    }

    Ok(inertia::render("Hello", props! { name }))
}
```
- `abort!` **return ngay** khỏi handler, nên handler phải trả `laravel::Result<_>`.
- Có thể kèm message: ``laravel::abort!(409, "The name {} is taken.", name)`` (cú pháp như `format!`).
- `/hello/Khien` vẫn chạy, `/hello/admin` ra `404`.

### 4. Error type riêng có status
Ví dụ quy tắc nghiệp vụ: **không cho xoá bài đã có comment**.

`app/src/http/handlers/posts.rs` (sửa):
```rust
use laravel::errors::Status;

use crate::models::{Comment, Post, PostPolicy, User};

#[derive(Debug, thiserror::Error, Status)]
#[error("A post with comments can't be deleted")]
#[status(409)]
pub struct PostHasComments;
```

Trong `destroy`, chèn kiểm tra ngay sau `authorize`:
```rust
pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    if Comment::query().filter(Comment::post_id.eq(post.id)).exists().await? {
        return Err(PostHasComments.into());
    }

    post.delete().await?;

    Ok(redirect!(index))
}
```
- `thiserror` đã có sẵn trong `Cargo.toml`. `#[error("...")]` là message, `#[status(409)]` là HTTP status khi lỗi này đi ra khỏi handler.
- `409` là expected outcome → **không** ghi log `error`.
- Giữ nguyên phần redirect hiện có của bạn (bài 22 có thể đã thêm flash message).
- Client JSON nhận `{"message": "A post with comments can't be deleted"}`; trình duyệt nhận trang lỗi `409`.

### 5. Trang lỗi thân thiện hơn
`HandleInertiaRequests::error_page` đã trả `Some("Error")`, nên mọi lỗi của request trình duyệt được render bằng `resources/js/pages/Error.tsx` với prop `error { status, message }` cùng shared props.

`app/resources/js/pages/Error.tsx` (sửa):
```tsx
import { Link } from '@inertiajs/react';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

const titles: Record<number, string> = {
    403: 'You are not allowed to do that',
    404: 'Page not found',
    409: 'That action conflicts with the current data',
    419: 'Your session expired, please reload',
    500: 'Something went wrong on our side',
};

export default function Error({ error }: Props) {
    return (
        <div className="flex min-h-screen items-center justify-center bg-white px-6 text-[#1b1b18]">
            <main className="space-y-3 text-center">
                <p className="text-5xl font-medium">{error.status}</p>
                <h1 className="text-lg">{titles[error.status] ?? 'Something went wrong'}</h1>
                <p className="text-sm text-[#706f6c]">{error.message}</p>
                <Link href="/posts" className="text-sm underline">
                    Back to posts
                </Link>
            </main>
        </div>
    );
}
```
- Trang HTML hiển thị status + reason phrase (ví dụ "Not Found"); riêng `403` hiển thị message của lỗi (ví dụ lời từ chối của policy).

### 6. Ghi log có cấu trúc
`app/src/http/handlers/posts.rs` (sửa) — trong `store`, sau khi tạo bài:
```rust
let post = create!(Post { user: &user, ..input }).await?;

tracing::info!(post.id = post.id, user.id = user.id, "Post created");
```

Trong `destroy`, lấy id **trước** khi xoá vì `post.delete()` nhận `post` theo giá trị (move):
```rust
let post_id = post.id;
post.delete().await?;

tracing::info!(post.id = post_id, user.id = user.id, "Post deleted");
```
- Đưa id vào **field** (`post.id = ...`), đừng nối vào chuỗi message: log aggregator tìm theo field được.
- Mỗi dòng log tự kèm `request{id, method, path, route}`, không cần tự ghi.
- Kiểu không phải số/chuỗi/bool phải thêm tiền tố: `%user.email` (Display) hoặc `?post.created_at` (Debug), nếu không sẽ không compile.

Đọc log:
```bash
docker compose logs -f app | grep -E 'Post (created|deleted)'
```

### 7. Ghi thêm ra file
`app/.env` (sửa):
```ini
LOG_CHANNEL=stderr,daily
LOG_LEVEL=info
LOG_DAILY_LEVEL=warn
```
- Stderr vẫn nhận mọi thứ từ `info`; file chỉ giữ `warn` và `error`, nằm ở `app/storage/logs/laravel.YYYY-MM-DD.log` (đã được gitignore).
- Mở lại `/boom` → dòng `ERROR` xuất hiện trong file.
- Muốn thấy `tracing::debug!` của riêng app: `LOG_LEVEL=info,app=debug`.

Xong thì **xoá `boom`** (handler + route).

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=boom   # sau khi xoá: không còn route nào
ls app/storage/logs/
docker compose logs app --since 5m | grep -E 'Post (created|deleted)|laravel::errors'
```
- `/hello/admin` → trang `404` mới (có link "Back to posts").
- Xoá bài có comment → trang `409`; xoá bài không có comment → thành công và có dòng log `Post deleted post.id=.. user.id=..`.
- `/posts/999999` → `404`, **không** có dòng `ERROR` nào trong log.

## Lưu ý
- **Luôn `APP_DEBUG=false` ở production:** debug page lộ stack trace, request data và message nội bộ.
- **Với lỗi do người dùng nhập**, ưu tiên validation hoặc `invalid!(field => "...")` (quay lại form kèm lỗi) thay vì trang lỗi. Trang `409` ở bước 4 chỉ để minh hoạ error type có status; nếu thấy phiền khi xoá bài, bỏ đoạn kiểm tra đó đi.
- **Muốn báo lỗi nhưng vẫn chạy tiếp** (ví dụ một service phụ chết): `laravel::report(error)` ghi log và gửi cho reporter, rồi handler tiếp tục.
- **Bỏ bớt lỗi khỏi log hoặc gửi lên Sentry:** cấu hình `with_errors` trong `src/app.rs` (`dont_report`, `report`, `report_all`) — xem [errors.md — Customizing the error handler](../../../docs/errors.md#customizing-the-error-handler).
- Docs chưa nói rõ prop `error.message` của component Inertia cho status khác `403` là message của lỗi hay reason phrase; trang HTML thì dùng reason phrase.
