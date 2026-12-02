# Lesson 34: JSON API and token auth

**Docs:** [routing.md — The default route files](../../../docs/routing.md#the-default-route-files), [responses.md — Strings and JSON](../../../docs/responses.md#strings-and-json), [responses.md — Created and no content](../../../docs/responses.md#created-and-no-content), [pagination.md — Paginating models](../../../docs/pagination.md#paginating-models), [pagination.md — Converting results to JSON](../../../docs/pagination.md#converting-results-to-json), [authentication.md — Stateless authentication](../../../docs/authentication.md#request-guards), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [validation.md](../../../docs/validation.md) (the section on `422` error responses), [queries.md](../../../docs/queries.md) / [models.md](../../../docs/models.md) (`Option<T>` columns accept `T`)

## Goal
- `GET /api/posts` (paginated) and `GET /api/posts/{post}` return JSON and are open to anyone.
- `POST /api/posts` creates a post when called with an `Authorization: Bearer <token>` header. No token returns `401`; invalid input returns a JSON `422`.
- The JSON never exposes the author's email.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `routes/api.php`, `/api` prefix added automatically | `src/routes/api.rs`, `/api` prefix added automatically |
| `return response()->json($post)` | `Json(post)` |
| `PostResource` (`JsonResource`) | a `#[derive(Serialize)]` struct + `From<Post>` |
| `response()->json($post, 201)` | `Created(post)` |
| `$posts->paginate(10)` returned as JSON | `Json(paginator)`: items under `data`, plus `links` and `total` |
| Sanctum / the `auth:api` guard | write a `RequestGuard` yourself + `Authenticate::via::<ApiTokens>()` |
| `$post->load('user')` | `post.load(Post::user).await?` |

- **Routes in the `api` group are stateless:** no session, no cookies, no CSRF check. That's why `auth.attempt`/`logout` don't apply here.
- **Validation returns JSON automatically:** a validation failure on an `api` route gets a `422` with `{ "message": ..., "errors": { "title": [...] } }` instead of a redirect.
- **`#[serde(skip)]`:** fields with this attribute don't appear in JSON. `User` already skips `password` and `remember_token`; this lesson also skips `api_token`.
- **Store only the token's hash:** the DB keeps the token's SHA-256, while the client holds the original. If the DB leaks, an attacker still can't use the tokens.

## Steps

### 1. Add an `api_token` column to users
```bash
docker compose exec app laravel make:migration add_api_token_to_users_table
```
`app/database/migrations/<timestamp>_add_api_token_to_users_table.rs` (edit the generated file)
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

`app/src/models/user.rs` (edit): add the field to `User`
```rust
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[serde(skip)]
    pub api_token: Option<String>,
```
- The column is nullable, so the field is `Option<String>`, and existing `create!(User ...)` calls don't need changes.

### 2. Add crates to hash tokens
```bash
docker compose exec app cargo add sha2 hex
```

### 3. A request guard that reads the bearer token
`app/src/http/guards.rs` (new)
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
`app/src/http/mod.rs` (edit)
```rust
pub mod guards;
pub mod handlers;
pub mod middleware;
```
- `#[singleton]` registers the guard in the container, so `app.rs` needs no changes (the container is lesson 35).

### 4. API handlers
`app/src/http/handlers/api/posts.rs` (new)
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
`app/src/http/handlers/api/mod.rs` (new)
```rust
pub mod posts;
```
`app/src/http/handlers/mod.rs` (edit): add `pub mod api;`

- `PostResource` plays the role of a PHP `JsonResource`: it sends out only the fields you pick. Returning `Post` directly would put the whole `user` object, email included, in the JSON.
- `NewPost` here is its own struct, not shared with the web form. The web form may already have an image upload field from lesson 27, and JSON clients don't send files.
- `author` is assigned before the other fields. The order isn't required, but it shows that `post.user` is still usable after the other fields have been moved out of `post`.

### 5. Declare the routes
`app/src/routes/api.rs` (edit)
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
- The path in this file is `/posts`; the real URL is `/api/posts`.

### 6. Run the migration and give Khien a token
```bash
docker compose exec app laravel migrate
TOKEN=$(openssl rand -hex 32); echo "$TOKEN"
docker compose exec postgres psql -U postgres -d laravel -c \
  "update users set api_token = encode(sha256(convert_to('$TOKEN', 'UTF8')), 'hex') where email = 'khien@example.com'"
```
- The DB keeps only the hash. The printed `$TOKEN` is what the client uses, so save it.
- Extra exercise: write a `users:token <email>` console command (like lesson 31) that generates a token and stores its hash, instead of the SQL above.

## Check
```bash
curl -s http://localhost:8686/api/posts | python3 -m json.tool | head -30
curl -s http://localhost:8686/api/posts/1 | python3 -m json.tool

curl -s -i -X POST http://localhost:8686/api/posts --json '{"title":"From API","body":"Hello"}'
curl -s -i -X POST http://localhost:8686/api/posts -H "Authorization: Bearer $TOKEN" --json '{"title":"","body":""}'
curl -s -i -X POST http://localhost:8686/api/posts -H "Authorization: Bearer $TOKEN" --json '{"title":"From API","body":"Hello"}'
```
- `/api/posts`: you should see `current_page`, `data` (each item has `author` and no email), `links`, and `total`. Add `?page=2` for the next page.
- POST without a token: `401`. Valid token but empty input: `422` with `errors.title` and `errors.body`. Valid input: `201 Created`, with the new post as the body.
- Open `/posts` on the web: the "From API" post shows up with Khien as the author.

## Notes
- `curl --json` sets the `Content-Type` and `Accept: application/json` headers. Without `Accept: application/json`, a request with no token gets redirected to `/login` instead of receiving `401`.
- If lessons 28–29 had you dispatch an event/job in the web `posts::store`, `api::posts::store` must do the same. Better to extract that into a shared function.
- To rate-limit the whole API, attach `Throttle` to the `api` group in `src/app.rs`: `middleware.api(|api| { api.append(Throttle::per_minute(60)); })` ([rate-limiting.md](../../../docs/rate-limiting.md#throttling-routes)). When a route uses a guard, put `Throttle` **after** `Authenticate::via` so it counts per user.
- The docs only show a comparison example like `User::api_token.eq(hash)` and state generally that `Option<T>` columns accept `T`. They don't say the column must be declared with `.length(64)`. A hex SHA-256 hash is always exactly 64 characters.
