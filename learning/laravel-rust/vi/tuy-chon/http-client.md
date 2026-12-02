# Tuỳ chọn: HTTP client

**Docs:** [http-client.md — Making requests](../../../../docs/http-client.md#making-requests), [http-client.md — Responses](../../../../docs/http-client.md#responses), [http-client.md — URL parameters](../../../../docs/http-client.md#url-parameters), [http-client.md — Timeouts](../../../../docs/http-client.md#timeouts), [http-client.md — Retries](../../../../docs/http-client.md#retries), [http-client.md — Error handling](../../../../docs/http-client.md#error-handling), [errors.md](../../../../docs/errors.md)

## Mục tiêu
- `GET /github/{username}` gọi GitHub API rồi trả về JSON gồm login, tên và số repo public.
- Username không tồn tại thì trả `404`. GitHub chậm hoặc lỗi thì có timeout và retry.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `Http::get($url)` | `client::get(url).await?` |
| `Http::timeout(5)->retry(3, 200)` | `.timeout(5.seconds()).retry(3, 200.milliseconds())` |
| `$response->throw()` | `.ensure_successful()` |
| `$response->json()` | `response.json::<T>()?` (đồng bộ, vì body đã đọc xong) |

- Response 4xx/5xx vẫn là `Ok(response)`. `?` chỉ báo lỗi khi không gửi được request hoặc bị timeout. Muốn 4xx/5xx thành lỗi thì gọi `ensure_successful()`.
- Không nối input của người dùng vào URL bằng `format!`. Dùng placeholder `{name}` và `url_parameters`, để giá trị được percent-encode thành đúng một đoạn path.
- Decode JSON thẳng vào một struct có `Deserialize`. Field có thể null thì khai báo `Option`.

## Các bước
### 1. Handler
`app/src/http/handlers/github_users.rs` (mới)
```rust
use laravel::http::client::{self, Error};
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct GitHubUser {
    pub login: String,
    pub name: Option<String>,
    pub public_repos: u32,
}

pub async fn show(Params(username): Params<String>) -> laravel::Result<Json<GitHubUser>> {
    let request = client::get("https://api.github.com/users/{username}")
        .url_parameters([("username", username.as_str())])
        .accept_json()
        .timeout(5.seconds())
        .retry(3, 200.milliseconds())
        .ensure_successful();

    match request.await {
        Ok(response) => Ok(Json(response.json()?)),
        Err(Error::Status(response)) if response.status() == 404 => Err(laravel::abort(404)),
        Err(error) => Err(error.into()),
    }
}
```
- `name` trên GitHub có thể là `null`, nên khai báo `Option<String>`.
- Lỗi còn lại, như GitHub trả 500 sau 3 lần thử, được chuyển thành `laravel::Error`. Laravel ghi log URL kèm đoạn đầu body rồi trả `500`.

`app/src/http/handlers/mod.rs` (sửa)
```rust
pub mod github_users;
```

### 2. Route
`app/src/routes/web.rs` (sửa)
```rust
use crate::http::handlers::github_users;

route.get("/github/{username}", github_users::show);
```

## Kiểm tra
```bash
curl -s http://localhost:8686/github/taylorotwell
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8686/github/khong-ton-tai-user-nay-123456
```
- Lệnh đầu trả về `{"login":"taylorotwell","name":"Taylor Otwell","public_repos":...}`.
- Lệnh thứ hai in ra `404`.

## Lưu ý
- Retry gửi lại đúng request cũ, nên chỉ retry những request idempotent (GET), hoặc request có idempotency key.
- Client tự gửi header `User-Agent: Laravel-Rust/<version>`. GitHub bắt buộc có User-Agent, và giá trị này là đủ.
- GitHub giới hạn 60 request/giờ cho request không có token. Gọi nhiều thì thêm `.token(...)` và đọc token từ config ([Base URLs and reusable requests](../../../../docs/http-client.md#base-urls-and-reusable-requests)).
- Khi viết test, dùng `client::fake()` để không gọi mạng thật ([Faking responses](../../../../docs/http-client.md#faking-responses)).
