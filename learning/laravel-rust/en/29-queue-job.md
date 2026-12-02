# Lesson 29: Queues and jobs

**Docs:** [queues.md — Creating jobs](../../../docs/queues.md#creating-jobs), [Models in jobs](../../../docs/queues.md#models-in-jobs), [Dispatching jobs](../../../docs/queues.md#dispatching-jobs), [Retries and timeouts](../../../docs/queues.md#retries-and-timeouts), [Running the worker](../../../docs/queues.md#running-the-worker), [Failed jobs](../../../docs/queues.md#failed-jobs), [Pausing queues](../../../docs/queues.md#pausing-queues), [events.md — Queued listeners](../../../docs/events.md#queued-listeners), [schema.md — Changing tables](../../../docs/schema.md#changing-tables)

## Goal
- After a post is created or edited, a background job counts its words and saves the count in a `word_count` column.
- See the job sit in the `jobs` table, watch the worker process it, and know how to inspect failed jobs.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:job CountPostWords` | write a struct in `src/jobs/` yourself, no registration needed |
| `class CountPostWords implements ShouldQueue` | `#[derive(Queueable)] struct` + `#[job] impl` |
| `public function handle()` | `async fn handle(self) -> laravel::Result<()>` |
| `use SerializesModels;` | a model field (`post: Post`) stores only the primary key; the worker reloads it when the job runs |
| `CountPostWords::dispatch($post)` | `CountPostWords { post }.dispatch().await?` |
| `public $tries = 3; public $backoff = 10;` | `#[job(tries = 3, backoff = 10.seconds())]` |
| `php artisan queue:work` | `laravel queue:work`, already running inside `laravel dev` |
| `php artisan queue:failed` / `queue:retry all` | `laravel queue:failed` / `laravel queue:retry all` |

- **Connection vs queue:** the connection is where jobs are stored. The app uses `QUEUE_CONNECTION=database`, i.e. the `jobs` table in Postgres. A queue is a named list on that connection; the default is `default`.
- **Jobs must be serializable**, because they sit in the DB until a worker picks them up. Only plain data or models, no connections or file handles.
- **Models in jobs:** dispatching stores only the `id`. Before `handle` runs, the worker reloads the post from the DB, so it always sees the latest data. If the post has been deleted, the worker drops the job without an error.
- **The worker runs the old binary until it restarts.** Under `laravel dev`, `nodemon` restarts the worker when you edit `src/`. In production you must run `laravel queue:restart` on every deploy.
- No retries unless you declare them: the default is `tries = 1`.

## Steps

### 1. Add the `word_count` column
```bash
docker compose exec app laravel make:migration add_word_count_to_posts_table
```

`app/database/migrations/<timestamp>_add_word_count_to_posts_table.rs` (edit the generated file)
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.integer("word_count").default(0);
        })
        .await
}
```
- `default(0)` means existing posts don't need a backfill like in lesson 15.

```bash
docker compose exec app laravel migrate
```

### 2. Add the field to the model
`app/src/models/post.rs` (edit)
```rust
#[model]
pub struct Post {
    pub id: i64,
    pub user_id: i64,
    pub title: String,
    pub body: String,
    #[default]
    pub word_count: i64,
    // ... other fields unchanged
}
```
- `#[default]` tells `create!` that the column has a database default, so `create!(Post { ... })` doesn't have to pass `word_count`.

### 3. Write the job
`app/src/jobs/count_post_words.rs` (new)
```rust
use laravel::model::update;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};

use crate::models::Post;

#[derive(Queueable)]
pub struct CountPostWords {
    pub post: Post,
}

#[job(tries = 3, backoff = 10.seconds())]
impl CountPostWords {
    async fn handle(self) -> laravel::Result<()> {
        let mut post = self.post;
        let count = post.body.split_whitespace().count() as i64;

        update!(post { word_count: count }).await?;

        Ok(())
    }
}
```

`app/src/jobs/mod.rs` (new)
```rust
mod count_post_words;

pub use count_post_words::CountPostWords;
```

`app/src/lib.rs` (edit): declare the module so Laravel can find the job
```rust
pub mod jobs;
```
- `handle(self)` takes `self` by value (move), like `post.delete()` in lesson 16: once the job finishes, it's gone.
- `tries = 3, backoff = 10.seconds()`: on failure, wait 10 seconds and retry, up to 3 attempts, then move it to `failed_jobs`.

### 4. Dispatch the job when creating and editing posts
`app/src/http/handlers/posts.rs` (edit)
```rust
use crate::jobs::CountPostWords;
```

In `store`, right after `let post = create!(Post { ... }).await?;` (keep that line as is, including `cover_path` from lesson 27):
```rust
CountPostWords { post: post.clone() }.dispatch().await?;
```

In `update`, right after the `update!(post { ... })` line:
```rust
CountPostWords { post: post.clone() }.dispatch().await?;
```
- `.clone()` is needed because the job takes ownership of `post`, while `redirect!(show, &post)` afterwards still uses it.
- `dispatch().await?` only pushes the job into the `jobs` table and returns immediately; the request doesn't wait for the word count.

### 5. Show the word count on the detail page
`app/resources/js/pages/Posts/Show.tsx` (edit)
```tsx
interface Post {
    // ... existing fields
    word_count: number;
}
```
Where the author is shown:
```tsx
<p className="text-sm text-[#706f6c]">
    by {post.user.name} · {post.word_count} từ
</p>
```

## Check
```bash
# Watch the worker process jobs (lines prefixed with [queue])
docker compose logs -f app | grep queue
```
- Create a new post. The log shows a line like `◆ …CountPostWords  12.3ms` (`◆` means success, `▲` means retrying).
- Reload the detail page to see the word count. If it's still 0, wait a few seconds: the worker polls the DB every 3 seconds (`--sleep=3`).

See the job in the table before it runs:
```bash
docker compose exec app laravel queue:pause default
# create a post in the browser, then:
docker compose exec postgres psql -U postgres -d laravel -c 'select id, queue, attempts from jobs'
docker compose exec app laravel queue:continue default
```
- While paused, the job sits in the `jobs` table and the word count stays 0. After `queue:continue`, the worker runs the job and the table empties again.

Try a failing job: temporarily add this line at the top of `handle`, then create a post:
```rust
Post::find_or_fail(0).await?;
```
```bash
docker compose exec app laravel queue:failed      # after about 20 seconds (3 attempts, 10 seconds apart)
docker compose exec app laravel queue:retry all   # push them back after removing the failing line
```

## Notes
- **Alternative: a queued listener.** Instead of dispatching a job from the handler, you can make the lesson 28 listener run in the background: add `Queueable` to the event's derive (`#[derive(Event, Queueable)]`) and switch to `#[listener(queued)]`. Use a job when the work belongs to a specific model. Use a queued listener when several pieces of work react to the same event.
- **Renaming or moving the job struct:** jobs already in the queue can no longer find the type. If that worries you, give it a fixed name with `#[job(name = "posts.count_words")]`.
- **Adding a field to the job:** older jobs in the queue don't have it. Mark it `#[serde(default)]` so they still deserialize.
- **Run it immediately, skipping the queue** (for debugging): set `QUEUE_CONNECTION=sync` in `app/.env`, or call `.dispatch_sync().await?`. Tests use `sync` by default.
- `update!` inside the job also updates `updated_at`, so the post's "last edited" date changes too.
