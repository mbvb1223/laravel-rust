# Lesson 23: Writing middleware

**Docs:** [middleware.md — Defining middleware](../../../docs/middleware.md#defining-middleware), [middleware.md — Middleware and responses](../../../docs/middleware.md#middleware-and-responses), [middleware.md — Middleware arguments](../../../docs/middleware.md#middleware-arguments), [middleware.md — Middleware groups](../../../docs/middleware.md#middleware-groups), [middleware.md — Ordering](../../../docs/middleware.md#ordering), [middleware.md — Laravel's default middleware](../../../docs/middleware.md#laravels-default-middleware), [logging.md — Writing log messages](../../../docs/logging.md#writing-log-messages)

## Goal
- Understand what the app's existing `example_middleware` does.
- Write `add_server_timing`: every web page returns a `server-timing` header showing how long the server took.
- Write `log_user`: log which user just opened a page that requires login, attached only to the `Authenticate` route group.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| a class with `handle($request, Closure $next)` | an `async` fn with `#[middleware]`, taking `request: Request, next: Next` |
| `$next($request)` | `next.run(request).await` |
| `abort(403)` | `laravel::abort!(403)` |
| `bootstrap/app.php` → `$middleware->web(append: ...)` | `src/app.rs` → `middleware.web(\|web\| { web.append(...); })` |
| `Route::middleware(['auth', 'log'])` | `route.middleware((Authenticate, log_user))` |
| `Log::info('...', [...])` | `tracing::info!(field = value, "...")` |

- **Before and after the handler:** code before `next.run(request)` runs before the handler; code after it runs once there's a response. Same as `$response = $next($request)` in PHP.
- **Middleware gets extractors just like handlers** (`Auth<User>`, services, config…). Put them **before** `request`.
- **Run order:** global → `web`/`api` group → route-group middleware → middleware attached directly to the route. The response travels back out in reverse order.
- **Global middleware runs before the session starts**, so it can't read the user or the session. Middleware that needs the user must be in the `web` group or attached to routes.
- Return type: middleware that never fails returns `Response`. Middleware that can stop the request (`abort!`, `?`) returns `laravel::Result<Response>`.

## Steps
### 1. Read the existing middleware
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
- `example_middleware` does nothing; it just passes the request on. It's appended to the end of the `web` group, so it runs for every route in `web.rs`, after `StartSession` and the Inertia middleware.
- The default `web` group already has `EncryptCookies`, `StartSession`, `PreventRequestForgery` (CSRF). See the table in [Laravel's default middleware](../../../docs/middleware.md#laravels-default-middleware).

### 2. Middleware that measures processing time
`app/src/http/middleware/server_timing.rs` (new)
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

### 3. Middleware that logs the user
`app/src/http/middleware/request_logging.rs` (new)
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
- `tracing` is already in `Cargo.toml`. Logs go to stderr by default (`LOG_CHANNEL=stderr` in `.env`), so you can see them with `docker compose logs`.

### 4. Declare the modules, drop `example_middleware`
`app/src/http/middleware/mod.rs` (edit, replace everything)
```rust
mod handle_inertia_requests;
mod request_logging;
mod server_timing;

pub use handle_inertia_requests::HandleInertiaRequests;
pub use request_logging::log_user;
pub use server_timing::add_server_timing;
```
- The file name differs from the function name (`request_logging.rs` holds `log_user`): `#[middleware]` also generates a type with the function's name (used for `without_middleware::<log_user>()`), so a module with the same name as the function risks a name clash.

### 5. Register `add_server_timing` in the `web` group
`app/src/app.rs` (edit)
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

### 6. Attach `log_user` to the login-only route group
`app/src/routes/web.rs` (edit)
```rust
use crate::http::middleware::log_user;

// ...
    route.middleware((Authenticate, log_user)).group(|route| {
        route.get("/posts/create", posts::create);
        // ... keep the rest of the group's routes as they are
    });
```
- With a tuple, middleware runs in the order written. `Authenticate` comes first, so by the time `log_user` runs there's definitely a user.

## Check
```bash
curl -sI http://localhost:8686/posts | grep -i server-timing
docker compose logs -f app | grep "Handling request"
```
- `curl` prints a line like `server-timing: app;dur=3`.
- In the browser: DevTools → Network → pick the `/posts` request → Timing tab; the "Server Timing" section has an `app` entry.
- Log in and open `/posts/create`: the terminal running `logs -f` shows a `Handling request` line with `user.id` and `path`. Opening `/posts` (not in the group) logs nothing.

## Notes
- If you register `log_user` as global middleware (`middleware.append(log_user)` directly in `with_middleware`, outside `web`), it runs before `StartSession`, so `auth.user()` is always `None`.
- **Middleware with parameters:** put parameters after `next`, and pass values when attaching to a route, e.g. `.middleware(ensure_role(Role::Admin))`. See [middleware.md — Middleware parameters](../../../docs/middleware.md#middleware-parameters).
- To make one route skip a group middleware: `.without_middleware::<log_user>()`.
- Middleware doesn't read the request body by itself. If you need form or JSON input, see [requests.md — Input in middleware](../../../docs/requests.md#input-in-middleware).
