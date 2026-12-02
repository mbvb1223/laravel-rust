# Lesson 28: Events and listeners

**Docs:** [events.md — Defining events](../../../docs/events.md#defining-events), [events.md — Defining listeners](../../../docs/events.md#defining-listeners), [events.md — Discovering tagged listeners](../../../docs/events.md#discovering-tagged-listeners), [events.md — Dispatching events](../../../docs/events.md#dispatching-events), [events.md — Failures](../../../docs/events.md#failures-and-cancellation), [events.md — Background dispatch](../../../docs/events.md#background-dispatch), [events.md — Database transactions](../../../docs/events.md#database-transactions), [models.md — Events](../../../docs/models.md#events)

## Goal
- Whenever there's a new comment, the handler fires a `CommentCreated` event and a listener writes a log line
- Another listener listens to the **model event** `Updated<Post>` and logs when a post's title changes — no handler changes needed
- Understand when listeners run and how a listener error affects the request

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:event CommentCreated` | a `#[derive(Event)]` struct in `src/events/mod.rs` |
| `php artisan make:listener` + registration/auto-discovery | `#[listener] pub async fn ...(event: Event<T>)` in `src/listeners/`, discovered automatically |
| `CommentCreated::dispatch(...)` / `event(new ...)` | `CommentCreated { .. }.dispatch().await?` |
| Eloquent `created`/`updated` events, Observers | `Created<M>`, `Updated<M>`, `Deleted<M>` from `laravel::model` |
| `$model->getOriginal('title')`, `wasChanged('title')` | `event.changes.old(Post::title)`, `event.changes.has(Post::title)` |
| Listener `implements ShouldQueue` | `#[listener(queued)]` — lesson 29 |

- **An event is a struct holding owned data** (`i64`, `String`…), not borrowed (`&str`) from the request, because listeners may run after the request is done.
- **Listeners are discovered automatically** in the `app` crate, as long as their module is declared in `src/lib.rs` (`pub mod listeners;` is already there).
- **`dispatch().await` runs listeners in order and waits for all of them.** If one listener returns an error, the remaining ones are skipped and `dispatch` returns that error; `?` turns it into a `500` for the request.
- **Inside a transaction**, listeners wait for the commit before running; on rollback the event is dropped. Outside a transaction they run immediately.
- **Model events fire after each single-model write** (`create!`, `update!`, `delete()`); bulk writes (`insert()`, update/delete on a query) don't fire them. The seeder has `without_events`, so `migrate:fresh --seed` doesn't trigger listeners.

## Steps
### 1. Define the event
`app/src/events/mod.rs` (edit) — add next to `ExampleEvent`:
```rust
#[derive(Event)]
pub struct CommentCreated {
    pub comment_id: i64,
    pub post_id: i64,
    pub user_id: i64,
}
```
- It carries only ids: listeners query whatever else they need. Lesson 30 uses `post_id` to find the author and send a notification.

### 2. A listener for your event
`app/src/listeners/mod.rs` (edit):
```rust
use laravel::event::{Event, listener};

use crate::events::{CommentCreated, ExampleEvent};

#[listener]
pub async fn log_comment(event: Event<CommentCreated>) {
    tracing::info!(
        comment.id = event.comment_id,
        post.id = event.post_id,
        user.id = event.user_id,
        "Comment created"
    );
}
```
- The first parameter, `Event<CommentCreated>`, tells Laravel which event this listener handles; `event.comment_id` is readable directly because `Event<T>` derefs to `T`.
- A listener returns `()` or `laravel::Result<()>`. Anything that can fail (queries, sending mail…) should return `Result`.

### 3. Fire the event from the handler
`app/src/http/handlers/post_comments.rs` (edit) — in `store` (lesson 24), keep the created comment and dispatch:
```rust
use crate::events::CommentCreated;

pub async fn store(
    Authenticated(user): Authenticated<User>,
    post: Post,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Redirect> {
    let comment = create!(Comment { post: &post, user: &user, ..input }).await?;

    CommentCreated {
        comment_id: comment.id,
        post_id: post.id,
        user_id: user.id,
    }
    .dispatch()
    .await?;

    Ok(redirect!(posts::show, &post))
}
```
- Your input struct name and redirect line from lesson 24 may differ — just bind `let comment = ...` and add the `CommentCreated { .. }.dispatch().await?` block.

### 4. A listener for a model event
Nothing to dispatch: Laravel fires `Updated<Post>` automatically after every `update!(post { .. })`.

`app/src/listeners/mod.rs` (edit) — add:
```rust
use laravel::model::Updated;

use crate::models::Post;

#[listener]
pub async fn log_post_rename(event: Event<Updated<Post>>) {
    if event.changes.has(Post::title) {
        let old: &str = event.changes.old(Post::title);

        tracing::info!(
            post.id = event.model.id,
            old_title = old,
            new_title = event.model.title.as_str(),
            "Post renamed"
        );
    }
}
```
- `event.model` is the post after the update; `event.changes` tells you which columns changed and their old values.
- `Created<Post>` and `Deleted<Post>` work the same way.

### 5. (Optional) Clean up the sample
`ExampleEvent` and `handle_example` aren't used anywhere. You can delete both and drop `ExampleEvent` from the `use` line in step 2.

## Check
```bash
docker compose logs -f app | grep -E 'Comment created|Post renamed'
```
- Log in, open a post, submit a comment → the log has `Comment created comment.id=.. post.id=.. user.id=..`, with `request{... path=/posts/../comments ...}`.
- Change the title of one of your posts → `Post renamed post.id=.. old_title=".." new_title=".."`. Change only the body (same title) → no such line.
- `docker compose exec app laravel migrate:fresh --seed` → **no** log lines from either listener (the seeder uses `without_events`, and seeded comments use `insert()`).

## Notes
- **A failing listener breaks the request:** because of `dispatch().await?`. If the side effect matters less than saving the comment, change it to:
  ```rust
  if let Err(error) = event.dispatch().await {
      laravel::report(error);
  }
  ```
- **To not make the request wait for listeners:** `.dispatch_background()?` (no `.await`) runs listeners in a background task in the same process. But it only lives in memory: a crash loses it, and there are no retries — for important work use a queued listener (lesson 29).
- **Don't use both `#[listener]` and `events.listen(...)` in `src/app.rs`** for the same function — the listener would run twice.
- **`nodemon` restarts both the server and the queue worker** when you edit `src/`, so a new listener takes effect as soon as the build finishes.
