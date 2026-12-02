# Lesson 35: Service container and context

**Docs:** [container.md — Introduction](../../../docs/container.md#introduction), [container.md — Registering services with attributes](../../../docs/container.md#service-functions), [container.md — Using services](../../../docs/container.md#using-services), [container.md — Singletons and shared state](../../../docs/container.md#services-are-shared), [configuration.md — Your own configuration sections](../../../docs/configuration.md#your-own-config-sections), [context.md — Adding to the context](../../../docs/context.md#adding-to-the-context), [context.md — Memoizing with once](../../../docs/context.md#memoizing-with-once), [logging.md — Adding context](../../../docs/logging.md#adding-context), [middleware.md — Middleware arguments](../../../docs/middleware.md#middleware-arguments)

## Goal
- The post detail page shows "~N phút đọc" (minutes to read). The number comes from a `ReadingTime` service pulled from the container. The words-per-minute rate lives in `.env`.
- Every log line in a logged-in user's request automatically gets `user_id="..."`, without passing it by hand.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `$this->app->singleton(ReadingTime::class, fn () => ...)` in a ServiceProvider | `#[singleton] async fn reading_time(...) -> laravel::Result<ReadingTime>` next to the service's code |
| `$this->app->bind(...)` | `#[bind]` (a fresh instance every time one is needed) |
| type-hinting `ReadingTime $reading` in a controller | a `reading: Inject<ReadingTime>` parameter |
| `app(ReadingTime::class)` | `laravel::resolve::<ReadingTime>().await?` |
| `config('services.reading.wpm')` | a `#[derive(Section)]` struct + a `Section<ReadingConfig>` parameter |
| `Context::add('user_id', ...)` (Laravel 11+) | `laravel::context::add("user_id", ...)` |
| `once(fn () => ...)` | `#[laravel::once]` |

- **When to use the container:** for types that hold configuration, clients for outside services, shared state, or anything you want to swap for a fake in tests. Stateless logic can stay a plain `pub async fn`, like the `stats` module in lesson 33. The docs say so explicitly.
- **A singleton is shared across all requests:** a service's fields hold only what every request uses (configuration, clients). Per-request data (the current user, …) is passed as method parameters.
- **A service is built the first time something needs it**, not at app startup. If its factory fails, the first request that needs the service gets the error.
- **Context:** every request, command, and job has its own context. Values you `context::add` are attached to every log line after that, travel with dispatched jobs, and are cleared when the request ends.
- **Three ways to "remember" a value:** `#[laravel::once]` lasts one request. The cache (lesson 33) lasts across requests. A singleton lasts for the life of the process.

## Steps

### 1. The `ReadingTime` service and its config section
`app/src/services/reading_time.rs` (new)
```rust
use laravel::config::Section;
use laravel::container::singleton;

#[derive(Clone, Section)]
pub struct ReadingConfig {
    #[env("READING_WORDS_PER_MINUTE", default = 200)]
    pub words_per_minute: u32,
}

pub struct ReadingTime {
    words_per_minute: u32,
}

impl ReadingTime {
    pub fn minutes(&self, text: &str) -> u32 {
        let words = text.split_whitespace().count() as u32;

        words.div_ceil(self.words_per_minute).max(1)
    }
}

#[singleton]
async fn reading_time(config: Section<ReadingConfig>) -> laravel::Result<ReadingTime> {
    Ok(ReadingTime {
        words_per_minute: config.words_per_minute,
    })
}
```
`app/src/services/mod.rs` (new)
```rust
pub mod reading_time;
```
`app/src/lib.rs` (edit): add
```rust
pub mod services;
```
- `#[singleton]` turns the `reading_time` function into the service's factory. Laravel finds it automatically; no registration in `app.rs`. The only requirement is that its module is declared, here via `pub mod services;`. Rust only compiles declared modules.
- Config sections need no registration either: Laravel reads them from the environment at startup. If `READING_WORDS_PER_MINUTE` is missing, `default = 200` is used.

### 2. Use the service in the `show` handler
`app/src/http/handlers/posts.rs` (edit): add an `Inject<ReadingTime>` parameter to `show` (lesson 18, changed in lesson 24)
```rust
use crate::services::reading_time::ReadingTime;

pub async fn show(reading_time: Inject<ReadingTime>, mut post: Post) -> laravel::Result<Page> {
    // ... load user + comments as in lesson 24 ...
    let reading_minutes = reading_time.minutes(&post.body);

    Ok(inertia::render("Posts/Show", props! { post, readingMinutes => reading_minutes }))
}
```
- `Inject<T>` derefs to `&T`, so you can call `reading_time.minutes(...)` directly.
- If `show`'s `props!` already has other props (such as `can`), keep them and just add `readingMinutes`.
- Where there are no handler parameters, such as in jobs, commands, or scheduled tasks, use `let reading_time = laravel::resolve::<ReadingTime>().await?;`.

`app/resources/js/pages/Posts/Show.tsx` (edit)
```tsx
interface Props {
    // ... existing props ...
    readingMinutes: number;
}

// below the author line:
<p className="text-sm text-[#706f6c]">~{readingMinutes} phút đọc</p>
```

### 3. Change the configuration through `.env`
`app/.env` (edit): add
```ini
READING_WORDS_PER_MINUTE=50
```
- `nodemon` also watches `.env`, so the server restarts by itself. Reload the detail page and the minutes go up.

### 4. Put `user_id` into the context for logs
`app/src/http/middleware/mod.rs` (edit): add a middleware
```rust
use laravel::auth::Auth;

use crate::models::User;

#[middleware]
pub async fn add_user_to_context(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if let Some(user) = auth.user().await? {
        laravel::context::add("user_id", user.id.to_string());
    }

    Ok(next.run(request).await)
}
```
`app/src/app.rs` (edit): add it to the `web` group, after the Inertia middleware
```rust
use crate::http::middleware::{HandleInertiaRequests, add_user_to_context, example_middleware};

middleware.web(|web| {
    web.append(inertia::middleware(HandleInertiaRequests))
        .append(example_middleware)
        .append(add_user_to_context);
});
```
- This middleware needs the session to know who's logged in. Global middleware runs before the session starts, so it goes in the `web` group, not globally.
- Laravel caches the resolved user for the whole request, so `auth.user()` here costs no extra query when the handler asks again.

### 5. Write a log line to see the context
In `posts::show`, before `Ok(...)`:
```rust
tracing::info!(post.id = post.id, "Post viewed");
```

## Check
```bash
docker compose logs -f app | grep "Post viewed"
```
- Open a post while **not** logged in: the log line has no `user_id`.
- Log in and open it again: the log line ends with `user_id="2"`, even though the handler never passed the user to `tracing::info!`.
- The detail page shows "~N phút đọc". Change `READING_WORDS_PER_MINUTE` and the number changes with it.

## Notes
- Register the service itself in the container, not `Arc<ReadingTime>`. The container already shares a single instance. Use `Arc<T>` only for a field of a service that depends on another service.
- A service that needs to mutate state (say, a counter) should use `AtomicU64` or `Mutex`, since methods only get `&self`. Don't hold a `std::sync::Mutex` across an `.await`, or the handler won't compile.
- `tokio::spawn` doesn't carry the context along. Use `laravel::task::spawn` so logging and helpers keep working inside the task.
- Every docs example passes a string to `context::add`, so this lesson uses `user.id.to_string()`. The docs don't say whether numbers are accepted directly.
