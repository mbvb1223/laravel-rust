# Optional: HTTP client

**Docs:** [http-client.md — Making requests](../../../../docs/http-client.md#making-requests), [http-client.md — Responses](../../../../docs/http-client.md#responses), [http-client.md — URL parameters](../../../../docs/http-client.md#url-parameters), [http-client.md — Timeouts](../../../../docs/http-client.md#timeouts), [http-client.md — Retries](../../../../docs/http-client.md#retries), [http-client.md — Error handling](../../../../docs/http-client.md#error-handling), [errors.md](../../../../docs/errors.md)

## Goal
- `GET /github/{username}` calls the GitHub API and returns JSON with the login, name, and number of public repos.
- An unknown username returns `404`. If GitHub is slow or failing, requests time out and retry.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `Http::get($url)` | `client::get(url).await?` |
| `Http::timeout(5)->retry(3, 200)` | `.timeout(5.seconds()).retry(3, 200.milliseconds())` |
| `$response->throw()` | `.ensure_successful()` |
| `$response->json()` | `response.json::<T>()?` (synchronous, since the body is already read) |

- A 4xx/5xx response is still `Ok(response)`. `?` only fails when the request couldn't be sent or timed out. To turn 4xx/5xx into errors, call `ensure_successful()`.
- Don't build URLs from user input with `format!`. Use a `{name}` placeholder and `url_parameters`, so the value is percent-encoded into exactly one path segment.
- Decode JSON straight into a struct that derives `Deserialize`. Declare fields that can be null as `Option`.

## Steps
### 1. Handler
`app/src/http/handlers/github_users.rs` (new)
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
- GitHub's `name` can be `null`, so it's declared as `Option<String>`.
- Any other error, such as GitHub returning 500 after 3 attempts, is converted into a `laravel::Error`. Laravel logs the URL with the start of the body and returns `500`.

`app/src/http/handlers/mod.rs` (edit)
```rust
pub mod github_users;
```

### 2. Route
`app/src/routes/web.rs` (edit)
```rust
use crate::http::handlers::github_users;

route.get("/github/{username}", github_users::show);
```

## Check
```bash
curl -s http://localhost:8686/github/taylorotwell
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8686/github/khong-ton-tai-user-nay-123456
```
- The first command returns `{"login":"taylorotwell","name":"Taylor Otwell","public_repos":...}`.
- The second prints `404`.

## Notes
- A retry resends the exact same request, so only retry idempotent requests (GET) or requests with an idempotency key.
- The client sends a `User-Agent: Laravel-Rust/<version>` header on its own. GitHub requires a User-Agent, and this value is enough.
- GitHub allows 60 requests per hour without a token. For heavier use, add `.token(...)` and read the token from config ([Base URLs and reusable requests](../../../../docs/http-client.md#base-urls-and-reusable-requests)).
- In tests, use `client::fake()` so nothing hits the real network ([Faking responses](../../../../docs/http-client.md#faking-responses)).
