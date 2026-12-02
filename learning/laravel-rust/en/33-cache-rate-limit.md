# Lesson 33: Cache and rate limiting

**Docs:** [cache.md — Retrieve and store](../../../docs/cache.md#retrieve-and-store), [cache.md — Removing items](../../../docs/cache.md#removing-items), [cache.md — Configuration](../../../docs/cache.md#configuration), [rate-limiting.md — Throttling routes](../../../docs/rate-limiting.md#throttling-routes), [rate-limiting.md — Responses](../../../docs/rate-limiting.md#responses), [context.md — Memoizing with once](../../../docs/context.md#memoizing-with-once)

## Goal
- The `/posts` page shows "N posts · M comments". Both numbers are cached for 10 minutes instead of being counted on every request.
- Creating or deleting a post, or adding a comment, clears the cache, so the numbers stay correct.
- Each user can post at most 5 comments per minute. Going over returns `429 Too Many Requests`.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `Cache::remember('stats', 600, fn () => ...)` | `cache::remember("stats", 10.minutes(), async \|\| ...).await?` |
| `Cache::forget('stats')` | `cache::forget("stats").await?` |
| `->middleware('throttle:5,1')` | `.middleware(Throttle::per_minute(5))` |
| `RateLimiter::for('comments', ...)` | `Throttle::per_minute(5).bucket("comments")` |
| `php artisan cache:clear` | `laravel cache:clear` |

- **Default store:** `.env` sets `CACHE_STORE=database`, so cached values live in the `cache` table (created by the app's `create_cache_table` migration). Without `CACHE_STORE`, Laravel uses `memory`: a per-process cache that's lost on restart.
- **Values are stored as JSON:** any type implementing `Serialize` + `Deserialize` can be cached. If you change the struct, `remember` treats an unreadable old value as a cache miss and recomputes it, without an error.
- **The `remember` closure returns `laravel::Result`:** you can use `?` inside it. If the closure fails, nothing is cached.
- **Rate limiting uses the cache too:** `Throttle`'s counters live in the default cache store. Logged-in users are counted by user id, guests by IP.
- **Three ways to "remember" a value:** the cache (this lesson) lasts across requests. `#[laravel::once]` lasts only for one request ([context.md](../../../docs/context.md#memoizing-with-once)). A singleton lasts for the life of the process (lesson 35).

## Steps

### 1. A `stats` module that reads and clears the cache
`app/src/stats.rs` (new)
```rust
use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::models::{Comment, Post};

const KEY: &str = "stats";

#[derive(Serialize, Deserialize)]
pub struct Stats {
    pub posts: u64,
    pub comments: u64,
}

pub async fn get() -> laravel::Result<Stats> {
    cache::remember(KEY, 10.minutes(), async || {
        Ok(Stats {
            posts: Post::query().count().await?,
            comments: Comment::query().count().await?,
        })
    })
    .await
}

pub async fn forget() -> laravel::Result<()> {
    cache::forget(KEY).await?;

    Ok(())
}
```
- This is stateless logic, so a few `pub async fn`s in a module are enough; no service or struct registered in the container (exactly what container.md recommends).

`app/src/lib.rs` (edit): add one line
```rust
pub mod stats;
```

### 2. Send `stats` to the Index page
`app/src/http/handlers/posts.rs` (edit): keep the query, search, and pagination from lessons 19–20, and only add `stats`:
```rust
use crate::stats;

pub async fn index(/* parameters from lessons 19–20 unchanged */) -> laravel::Result<Page> {
    // ... query + paginate as before ...
    let stats = stats::get().await?;

    Ok(inertia::render("Posts/Index", props! { posts, filters, stats }))
}
```
- Add `stats` to the existing `props!`. Keep the other props named as in lessons 19–20.

### 3. Clear the cache when data changes
In the 3 handlers that write data, call `stats::forget()` right after the DB write:

`app/src/http/handlers/posts.rs` (edit)
```rust
pub async fn store(/* ... */) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;
    stats::forget().await?;
    // ... redirect as before ...
}

pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;
    post.delete().await?;
    stats::forget().await?;
    // ... redirect as before ...
}
```

`app/src/http/handlers/post_comments.rs` (edit): in `store`, after `create!(Comment { ... })`:
```rust
stats::forget().await?;
```
- Deleting a post also deletes its comments (`cascade_on_delete`), so `destroy` must clear the cache too.
- Alternative: clear the cache in a `CommentCreated` listener (lesson 28). Then the handler doesn't need to know about the cache.

### 4. Show the numbers on the page
`app/resources/js/pages/Posts/Index.tsx` (edit)
```tsx
interface Props {
    // ... existing props ...
    stats: { posts: number; comments: number };
}

// in the JSX, right below <h1>Posts</h1>:
<p className="text-sm text-[#706f6c]">
    {stats.posts} bài · {stats.comments} bình luận
</p>
```
- Remember to destructure `stats` in the component's parameters: `export default function Index({ posts, stats, ... }: Props)`.

### 5. Limit how many comments a user can post
`app/src/routes/web.rs` (edit): inside the `Authenticate` group, add `Throttle` to the comment route from lesson 24
```rust
use laravel::http::middleware::Throttle;

route.middleware(Authenticate).group(|route| {
    // ... other routes unchanged ...
    route
        .post("/posts/{post}/comments", post_comments::store)
        .middleware(Throttle::per_minute(5).bucket("comments"));
});
```
- `bucket("comments")` gives this route its own counter. Without a bucket, every route using `per_minute(5)` would share one counter.
- The route is inside the `Authenticate` group, so `Throttle` counts by user id, not by IP.

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select key, expiration from cache'
docker compose exec app laravel cache:clear
```
- Open `/posts`: you should see the "N bài · M bình luận" line. The `cache` table has a key ending in `stats` (prefixed by `CACHE_PREFIX`, which defaults to a value derived from the app name).
- Create a post and go back to `/posts`: the post count goes up immediately, no 10-minute wait.
- Open a post's detail page and submit 6 comments within a minute. The 6th shows a `429` error page: `Error.tsx`, via the Inertia middleware's `error_page`.
- In DevTools → Network, the comment route's response has the `X-RateLimit-Limit: 5` and `X-RateLimit-Remaining` headers.

## Notes
- Throttle uses a token bucket: once you run out, you get 1 attempt back roughly every 12 seconds (60/5), instead of waiting a full minute.
- Login (lesson 14) uses hand-written `rate_limit::check/hit/clear` to count only failed logins. `Throttle` counts every request to the route.
- `cache:clear` can't clear the `memory` store of a running server. The `database` store (the one in use) can be cleared.
- `cache::flush()` / `cache:clear` wipe the **entire** `cache` table, rate-limit counters included.
