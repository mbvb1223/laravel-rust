# Lesson 26: Error handling and logging

**Docs:** [errors.md — Returning errors](../../../docs/errors.md#returning-errors), [errors.md — Errors with their own status](../../../docs/errors.md#errors-with-their-own-status), [errors.md — HTTP errors](../../../docs/errors.md#http-errors), [errors.md — Failures and expected outcomes](../../../docs/errors.md#failures-and-expected-outcomes), [errors.md — Error pages](../../../docs/errors.md#error-pages), [errors.md — Debug mode](../../../docs/errors.md#debug-mode), [logging.md — Writing log messages](../../../docs/logging.md#writing-log-messages), [logging.md — Structured fields](../../../docs/logging.md#structured-fields), [logging.md — Channels](../../../docs/logging.md#channels)

## Goal
- Understand how an error travels from a handler (`?`) to an error page, and when it gets logged
- Return errors yourself with `abort!` and with your own error type that has an HTTP status
- A friendlier `Error.tsx` page; structured logs when creating/deleting posts, and reading logs in Docker

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `throw new Exception(...)` | `return Err(laravel::Error::msg("..."))` or `?` on any `std::error::Error` |
| `abort(404)` | `laravel::abort!(404)` (macro, returns immediately) |
| `abort_if($cond, 403)` | `laravel::abort_if(cond, 403)?` |
| `$model ?? abort(404)` | `User::find(id).await?.or_abort(404)?` |
| Exception class + `render()` returning a status | `#[derive(thiserror::Error, Status)]` + `#[status(409)]` |
| `report($e)` | `laravel::report(error)` |
| `Log::info('Post created', ['post_id' => 1])` | `tracing::info!(post.id = 1, "Post created")` |
| `storage/logs/laravel.log` | writes to **stderr** by default; enable the `daily` channel to get files in `storage/logs` |

- **Errors are values, not exceptions:** handlers return `laravel::Result<T>`; `?` turns any error into a `laravel::Error`. Without its own status it's a `500`.
- **Failure vs expected outcome:** `5xx` is a *failure* — logged at `error` level, and the message is hidden ("Server Error") when `APP_DEBUG=false`. `4xx` (`404`, `403`, `422`…) is an *expected outcome* — not logged.
- **`ModelNotFound` carries a `404` status:** that's why route model binding on `/posts/999999` gives a 404 without you writing a line.
- **`.context("...")` / `.with_context(|| ...)`:** add a description for the log (e.g. `post 42 can't be loaded: ...`) while keeping the original status. Context is for developers only; users don't see it.
- **A panic doesn't crash the server:** Laravel catches it, logs file:line, and returns `500`. But use panics only for bugs; return a `Result` for anticipated errors.

## Steps
### 1. Look at the errors you already have
No code changes, just try:
- http://localhost:8686/posts/999999 → `404` (route model binding can't find the post).
- Log out, then visit http://localhost:8686/posts/create → redirected to `/login` (`Authenticate` middleware).
- Log in as user A and delete user B's post (edit the URL or use curl as in lesson 16) → `403` (policy).
- Submit the create form empty → the browser is redirected back to the form with validation errors; a JSON client gets `422`.

### 2. A 500 error and debug mode
Create a **temporary** route that always fails.

`app/src/http/handlers/hello.rs` (edit) — add:
```rust
pub async fn boom() -> laravel::Result<String> {
    Err(laravel::Error::msg("the boom route always fails"))
}
```

`app/src/routes/web.rs` (edit) — add next to the `/hello/{name}` route:
```rust
route.get("/boom", hello::boom);
```

- Open http://localhost:8686/boom: since `.env` has `APP_DEBUG=true`, you see the **debug page** with the message, the `hello.rs:..` location, the cause chain and the request.
- Check the log: `docker compose logs app --since 1m | grep boom` → an `ERROR request{... path=/boom ...}: laravel::errors: the boom route always fails type=... location=src/http/handlers/hello.rs:..` line.
- Set `APP_DEBUG=false` in `app/.env`, wait for the server to restart itself (nodemon watches `.env`), open `/boom` again → only a `500` page with "Server Error". The internal message isn't exposed.
- Set `APP_DEBUG=true` back. Keep the `/boom` route until the end of step 6, then delete both the handler and the route.

### 3. `abort!` in a handler
`app/src/http/handlers/hello.rs` (edit) — `show` now returns a `Result` so it can stop early:
```rust
pub async fn show(Params(name): Params<String>) -> laravel::Result<Page> {
    if name == "admin" {
        laravel::abort!(404);
    }

    Ok(inertia::render("Hello", props! { name }))
}
```
- `abort!` **returns immediately** from the handler, so the handler must return `laravel::Result<_>`.
- You can add a message: ``laravel::abort!(409, "The name {} is taken.", name)`` (`format!` syntax).
- `/hello/Khien` still works, `/hello/admin` gives `404`.

### 4. Your own error type with a status
Example business rule: **posts that have comments can't be deleted**.

`app/src/http/handlers/posts.rs` (edit):
```rust
use laravel::errors::Status;

use crate::models::{Comment, Post, PostPolicy, User};

#[derive(Debug, thiserror::Error, Status)]
#[error("A post with comments can't be deleted")]
#[status(409)]
pub struct PostHasComments;
```

In `destroy`, add the check right after `authorize`:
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
- `thiserror` is already in `Cargo.toml`. `#[error("...")]` is the message, `#[status(409)]` is the HTTP status when this error leaves the handler.
- `409` is an expected outcome → **not** logged at `error`.
- Keep your existing redirect part (lesson 22 may have added a flash message).
- A JSON client gets `{"message": "A post with comments can't be deleted"}`; a browser gets the `409` error page.

### 5. A friendlier error page
`HandleInertiaRequests::error_page` already returns `Some("Error")`, so every browser request error is rendered with `resources/js/pages/Error.tsx`, with an `error { status, message }` prop plus the shared props.

`app/resources/js/pages/Error.tsx` (edit):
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
- The HTML page shows the status + reason phrase (e.g. "Not Found"); only `403` shows the error's message (e.g. the policy's denial text).

### 6. Structured logging
`app/src/http/handlers/posts.rs` (edit) — in `store`, after creating the post:
```rust
let post = create!(Post { user: &user, ..input }).await?;

tracing::info!(post.id = post.id, user.id = user.id, "Post created");
```

In `destroy`, grab the id **before** deleting, because `post.delete()` takes `post` by value (move):
```rust
let post_id = post.id;
post.delete().await?;

tracing::info!(post.id = post_id, user.id = user.id, "Post deleted");
```
- Put ids in **fields** (`post.id = ...`) rather than concatenating them into the message: log aggregators can search by field.
- Each log line automatically carries `request{id, method, path, route}`; no need to log it yourself.
- Types that aren't numbers/strings/bools need a prefix: `%user.email` (Display) or `?post.created_at` (Debug), otherwise it won't compile.

Read the logs:
```bash
docker compose logs -f app | grep -E 'Post (created|deleted)'
```

### 7. Also write to a file
`app/.env` (edit):
```ini
LOG_CHANNEL=stderr,daily
LOG_LEVEL=info
LOG_DAILY_LEVEL=warn
```
- Stderr still gets everything from `info`; the file keeps only `warn` and `error`, at `app/storage/logs/laravel.YYYY-MM-DD.log` (already gitignored).
- Open `/boom` again → the `ERROR` line shows up in the file.
- To see the app's own `tracing::debug!`: `LOG_LEVEL=info,app=debug`.

When done, **delete `boom`** (handler + route).

## Check
```bash
docker compose exec app laravel route:list --path=boom   # after deleting: no routes left
ls app/storage/logs/
docker compose logs app --since 5m | grep -E 'Post (created|deleted)|laravel::errors'
```
- `/hello/admin` → the new `404` page (with a "Back to posts" link).
- Deleting a post with comments → `409` page; deleting a post without comments → succeeds and logs `Post deleted post.id=.. user.id=..`.
- `/posts/999999` → `404`, with **no** `ERROR` line in the log.

## Notes
- **Always `APP_DEBUG=false` in production:** the debug page exposes stack traces, request data and internal messages.
- **For user-input errors**, prefer validation or `invalid!(field => "...")` (back to the form with errors) over an error page. The `409` page in step 4 only illustrates an error type with a status; if it gets in the way of deleting posts, drop that check.
- **To report an error but keep going** (e.g. a secondary service is down): `laravel::report(error)` logs it and sends it to the reporter, then the handler continues.
- **To keep some errors out of the log or send them to Sentry:** configure `with_errors` in `src/app.rs` (`dont_report`, `report`, `report_all`) — see [errors.md — Customizing the error handler](../../../docs/errors.md#customizing-the-error-handler).
- The docs don't say whether the Inertia component's `error.message` prop for statuses other than `403` is the error's message or the reason phrase; the HTML page uses the reason phrase.
