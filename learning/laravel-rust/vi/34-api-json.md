# Bài 34: API JSON và token auth

**Docs:** [routing.md — The default route files](../../../docs/routing.md#the-default-route-files), [responses.md — Strings and JSON](../../../docs/responses.md#strings-and-json), [responses.md — Created and no content](../../../docs/responses.md#created-and-no-content), [pagination.md — Paginating models](../../../docs/pagination.md#paginating-models), [pagination.md — Converting results to JSON](../../../docs/pagination.md#converting-results-to-json), [authentication.md — Stateless authentication](../../../docs/authentication.md#request-guards), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [validation.md](../../../docs/validation.md) (mục lỗi trả về `422`), [queries.md](../../../docs/queries.md) / [models.md](../../../docs/models.md) (`Option<T>` columns accept `T`)

## Mục tiêu
- `GET /api/posts` (có phân trang) và `GET /api/posts/{post}` trả về JSON, ai cũng gọi được.
- `POST /api/posts` tạo bài khi gửi kèm header `Authorization: Bearer <token>`. Không có token thì nhận `401`, input sai thì nhận `422` dạng JSON.
- JSON trả ra không lộ email của tác giả.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `routes/api.php`, tự thêm tiền tố `/api` | `src/routes/api.rs`, tự thêm tiền tố `/api` |
| `return response()->json($post)` | `Json(post)` |
| `PostResource` (`JsonResource`) | một struct `#[derive(Serialize)]` + `From<Post>` |
| `response()->json($post, 201)` | `Created(post)` |
| `$posts->paginate(10)` trả JSON | `Json(paginator)`: dữ liệu nằm trong `data`, kèm `links` và `total` |
| Sanctum / guard `auth:api` | tự viết `RequestGuard` + `Authenticate::via::<ApiTokens>()` |
| `$post->load('user')` | `post.load(Post::user).await?` |

- **Route trong nhóm `api` là stateless:** không có session, không có cookie, không kiểm tra CSRF. Vì vậy `auth.attempt`/`logout` không dùng được ở đây.
- **Validation tự trả JSON:** route trong nhóm `api` khi validate lỗi nhận `422` kèm `{ "message": ..., "errors": { "title": [...] } }`, không bị redirect.
- **`#[serde(skip)]`:** field nào có attribute này thì không xuất hiện trong JSON. `User` đang skip `password` và `remember_token`, bài này skip thêm `api_token`.
- **Chỉ lưu hash của token:** DB lưu SHA-256 của token, client giữ bản gốc. Nếu DB bị lộ, kẻ tấn công cũng không dùng được token.

## Các bước

### 1. Thêm cột `api_token` cho users
```bash
docker compose exec app laravel make:migration add_api_token_to_users_table
```
`app/database/migrations/<timestamp>_add_api_token_to_users_table.rs` (sửa file vừa sinh)
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("api_token").length(64).nullable().unique();
        })
        .await
}
```

`app/src/models/user.rs` (sửa): thêm field vào `User`
```rust
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[serde(skip)]
    pub api_token: Option<String>,
```
- Cột cho phép null nên field là `Option<String>`, và `create!(User ...)` cũ không cần sửa.

### 2. Cài crate để hash token
```bash
docker compose exec app cargo add sha2 hex
```

### 3. Request guard đọc bearer token
`app/src/http/guards.rs` (mới)
```rust
use laravel::auth::RequestGuard;
use laravel::container::singleton;
use laravel::prelude::*;
use sha2::{Digest, Sha256};

use crate::models::User;

#[singleton]
pub struct ApiTokens;

impl RequestGuard for ApiTokens {
    type User = User;

    async fn user(&self, request: &Request) -> laravel::Result<Option<User>> {
        let Some(token) = request.bearer_token() else {
            return Ok(None);
        };

        let hash = hex::encode(Sha256::digest(token));

        User::first_where(User::api_token.eq(hash)).await
    }
}
```
`app/src/http/mod.rs` (sửa)
```rust
pub mod guards;
pub mod handlers;
pub mod middleware;
```
- `#[singleton]` đăng ký guard vào container, nên không cần sửa `app.rs` (container: bài 35).

### 4. Handler cho API
`app/src/http/handlers/api/posts.rs` (mới)
```rust
use laravel::http::Created;
use laravel::model::create;
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{Post, User};

#[laravel::input(fills = Post)]
#[validate(authenticated)]
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

#[derive(Serialize)]
pub struct PostResource {
    id: i64,
    title: String,
    body: String,
    author: String,
    created_at: Timestamp,
}

impl From<Post> for PostResource {
    fn from(post: Post) -> Self {
        Self {
            author: post.user.name.clone(),
            id: post.id,
            title: post.title,
            body: post.body,
            created_at: post.created_at,
        }
    }
}

pub async fn index() -> laravel::Result<Json<Paginator<PostResource>>> {
    let posts = Post::query()
        .with(Post::user)
        .order_by(Post::created_at.desc())
        .paginate(10)
        .await?
        .map(PostResource::from);

    Ok(Json(posts))
}

pub async fn show(mut post: Post) -> laravel::Result<Json<PostResource>> {
    post.load(Post::user).await?;

    Ok(Json(post.into()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Created<PostResource>> {
    let mut post = create!(Post { user: &user, ..input }).await?;
    post.load(Post::user).await?;

    Ok(Created(post.into()))
}
```
`app/src/http/handlers/api/mod.rs` (mới)
```rust
pub mod posts;
```
`app/src/http/handlers/mod.rs` (sửa): thêm `pub mod api;`

- `PostResource` đóng vai trò như `JsonResource` bên PHP: chỉ gửi ra những field bạn chọn. Nếu trả thẳng `Post`, JSON sẽ có cả object `user`, bao gồm email.
- `NewPost` ở đây là struct riêng, không dùng chung với form web. Lý do: form web có thể đã có thêm field upload ảnh từ bài 27, mà client JSON không gửi file.
- `author` được gán trước các field khác. Thứ tự này không bắt buộc, nhưng nó cho thấy `post.user` vẫn dùng được sau khi các field khác đã bị move ra khỏi `post`.

### 5. Khai báo route
`app/src/routes/api.rs` (sửa)
```rust
use laravel::auth::Authenticate;
use laravel::prelude::*;
use serde_json::json;

use crate::http::guards::ApiTokens;
use crate::http::handlers::api::posts;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));

    route.get("/posts", posts::index);
    route.get("/posts/{post}", posts::show);

    route.middleware(Authenticate::via::<ApiTokens>()).group(|route| {
        route.post("/posts", posts::store);
    });
}
```
- Path trong file viết là `/posts`, URL thật là `/api/posts`.

### 6. Chạy migration và cấp token cho Khien
```bash
docker compose exec app laravel migrate
TOKEN=$(openssl rand -hex 32); echo "$TOKEN"
docker compose exec postgres psql -U postgres -d laravel -c \
  "update users set api_token = encode(sha256(convert_to('$TOKEN', 'UTF8')), 'hex') where email = 'khien@example.com'"
```
- DB chỉ giữ hash. Giá trị `$TOKEN` in ra là thứ client dùng, nên lưu lại.
- Bài tập thêm: viết console command `users:token <email>` (như bài 31) để sinh token và lưu hash, thay cho câu SQL ở trên.

## Kiểm tra
```bash
curl -s http://localhost:8686/api/posts | python3 -m json.tool | head -30
curl -s http://localhost:8686/api/posts/1 | python3 -m json.tool

curl -s -i -X POST http://localhost:8686/api/posts --json '{"title":"From API","body":"Hello"}'
curl -s -i -X POST http://localhost:8686/api/posts -H "Authorization: Bearer $TOKEN" --json '{"title":"","body":""}'
curl -s -i -X POST http://localhost:8686/api/posts -H "Authorization: Bearer $TOKEN" --json '{"title":"From API","body":"Hello"}'
```
- `/api/posts`: thấy `current_page`, `data` (mỗi phần tử có `author`, không có email), `links`, `total`. Thêm `?page=2` để xem trang tiếp theo.
- POST không có token: `401`. Token đúng nhưng input rỗng: `422` kèm `errors.title`, `errors.body`. Input hợp lệ: `201 Created`, body là bài vừa tạo.
- Mở `/posts` trên web: bài "From API" hiện với tác giả Khien.

## Lưu ý
- `curl --json` tự đặt header `Content-Type` và `Accept: application/json`. Thiếu `Accept: application/json` thì request không có token sẽ bị redirect sang `/login`, thay vì nhận `401`.
- Nếu ở bài 28–29 bạn dispatch event/job trong `posts::store` của web, `api::posts::store` cũng phải làm giống vậy. Nên tách phần đó thành một hàm dùng chung.
- Muốn giới hạn tốc độ toàn bộ API thì gắn `Throttle` vào nhóm `api` trong `src/app.rs`: `middleware.api(|api| { api.append(Throttle::per_minute(60)); })` ([rate-limiting.md](../../../docs/rate-limiting.md#throttling-routes)). Khi route dùng guard, đặt `Throttle` **sau** `Authenticate::via` để nó đếm theo user.
- Docs chỉ đưa ví dụ so sánh `User::api_token.eq(hash)` và có ghi chung rằng cột `Option<T>` nhận giá trị `T`. Docs không nói rõ cột này phải khai báo `.length(64)`. Hash SHA-256 dạng hex luôn dài đúng 64 ký tự.
