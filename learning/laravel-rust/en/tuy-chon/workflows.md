# Optional: Workflows

**Docs:** [workflows.md — Introduction](../../../../docs/workflows.md#introduction), [workflows.md — The workflow tables](../../../../docs/workflows.md#the-workflow-tables), [workflows.md — Defining workflows](../../../../docs/workflows.md#defining-workflows), [workflows.md — Starting runs](../../../../docs/workflows.md#starting-runs), [workflows.md — Steps](../../../../docs/workflows.md#steps), [workflows.md — Rules for handle](../../../../docs/workflows.md#rules-for-handle), [workflows.md — Commands](../../../../docs/workflows.md#commands)

## Goal
- When someone registers, run a multi-step process: wait 2 minutes, count the user's posts, and log a reminder if they haven't written any.
- Inspect each run's state with `workflow:list` and `workflow:show`.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| A chain of jobs with `->delay()` + a status column you manage yourself | One `async fn handle` with `run.step` and `run.sleep` |
| Not built in | `laravel workflow:list`, `workflow:show {id}`, `workflow:retry {id}` |

- Each "advance" is a queued job. The worker runs `handle` again from the top and skips steps whose results are already stored.
- All I/O (DB queries, HTTP calls) must go inside `run.step(...)`. Awaiting anything other than `&Run` fails the run.
- Step names must be unique within a run.
- While a run `sleep`s, no worker waits on it: Laravel schedules a delayed job.

## Steps
### 1. Workflow tables
```bash
docker compose exec app laravel make:migration create_workflow_tables
```
`app/database/migrations/<timestamp>_create_workflow_tables.rs` (replace the whole file)
```rust
laravel::workflow::tables!();
```
```bash
docker compose exec app laravel migrate
```

### 2. Write the workflow
`app/src/workflows/remind_new_user.rs` (new)
```rust
use laravel::queue::Queueable;
use laravel::time::ToSpan;
use laravel::workflow::{Run, workflow};

use crate::models::Post;

#[derive(Queueable)]
pub struct RemindNewUser {
    pub user_id: i64,
}

#[workflow(name = "users.remind_new_user")]
impl RemindNewUser {
    async fn handle(self, run: &Run) -> laravel::Result<()> {
        run.sleep(2.minutes()).await?;

        let posts = run.step("count posts", self.count_posts()).await?;

        if posts == 0 {
            run.step("log reminder", self.log_reminder()).await?;
        }

        Ok(())
    }
}

impl RemindNewUser {
    async fn count_posts(&self) -> laravel::Result<u64> {
        Post::query().filter(Post::user_id.eq(self.user_id)).count().await
    }

    async fn log_reminder(&self) -> laravel::Result<()> {
        tracing::info!(user_id = self.user_id, "New user has not written a post yet");

        Ok(())
    }
}
```
- Store `user_id` rather than the whole `User` model, because the data can change while the run is sleeping.
- `name = "users.remind_new_user"` pins the run's name. If you later rename the struct or move the file, runs in flight still find their code.
- The helpers live in a separate `impl` for clarity: `#[workflow]` only needs `handle`.

`app/src/workflows/mod.rs` (new)
```rust
mod remind_new_user;

pub use remind_new_user::RemindNewUser;
```

`app/src/lib.rs` (edit)
```rust
pub mod workflows;
```

### 3. Start a run on registration
`app/src/http/handlers/registrations.rs` (edit, in `store`, after creating the user)
```rust
use crate::workflows::RemindNewUser;

RemindNewUser { user_id: user.id }.start().await?;
```

## Check
```bash
docker compose exec app laravel workflow:list
docker compose exec app laravel workflow:show <id>
docker compose logs -f app | grep "has not written"
```
- Register a new account at `/register`. `workflow:list` shows the new run sleeping.
- After 2 minutes, if that account hasn't written a post, the log shows the reminder line and `workflow:show` lists all 3 steps (`sleep 1`, `count posts`, `log reminder`).
- Register another account and write a post within 2 minutes: the run finishes without a `log reminder` step.

## Notes
- Workflows need a queue connection that supports delays. The app uses `QUEUE_CONNECTION=database`, which does.
- Renaming a step that has side effects while runs are in flight makes that step run again. See the [table of safe changes](../../../../docs/workflows.md#changing-a-workflow-with-runs-in-flight).
- In production, schedule `workflow:recover` and `workflow:prune` (lesson 32) to rescue stuck runs and clean up the tables.
