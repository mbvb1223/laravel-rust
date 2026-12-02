# Lesson 32: Task scheduling

**Docs:** [scheduling.md — Defining schedules](../../../docs/scheduling.md#defining-schedules), [Scheduling commands and programs](../../../docs/scheduling.md#scheduling-commands-and-programs), [Scheduling queued jobs](../../../docs/scheduling.md#scheduling-queued-jobs), [Running the scheduler](../../../docs/scheduling.md#running-the-scheduler), [Running the scheduler locally](../../../docs/scheduling.md#running-the-scheduler-locally), [Frequencies and constraints](../../../docs/scheduling.md#frequencies-and-constraints), [Preventing overlap](../../../docs/scheduling.md#preventing-overlap), [Task output](../../../docs/scheduling.md#task-output), [queues.md — Failed jobs](../../../docs/queues.md#failed-jobs)

## Goal
- The `posts:stats` command (lesson 31) runs every minute on its own, writing its output to `storage/logs/posts-stats.log`.
- An async function logs the post count every 5 minutes, and the `failed_jobs` table (lesson 29) is cleaned up daily.
- Know how to run the scheduler in development and in production.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `routes/console.php` / `Kernel::schedule()` | a `#[schedule::tasks]` function in `src/console/mod.rs` |
| `Schedule::command('posts:stats')->everyMinute()` | `schedule.command("posts:stats").every_minute()` |
| `Schedule::call(fn () => ...)` | `schedule.call(async_fn)` |
| `Schedule::job(new Job)` | `schedule.job(Job { ... })` |
| `->withoutOverlapping()` | `.without_overlapping()` |
| `->appendOutputTo(...)` | `.append_output_to(...)` |
| `php artisan schedule:work` / `schedule:list` | `laravel schedule:work` / `laravel schedule:list` |
| cron `* * * * * php artisan schedule:run` | cron `* * * * * ./app schedule:run` |

- **The schedule lives in code and is committed with the app.** The server needs just one cron line calling `schedule:run` every minute. That command checks which tasks are due that minute and runs them.
- **Three kinds of tasks:**
  - `command`: runs one of the app's commands in a new process.
  - `call`: runs an async function inside the `schedule:run` process.
  - `job`: pushes a job onto the queue for the worker. Use `job` for anything that takes more than a few seconds, since a deploy or crash can cut a `call` short.
- **All times are UTC.** `daily_at("08:00")` is 15:00 Vietnam time.
- **`laravel dev` doesn't run the scheduler**; it only runs the server, the queue, and Vite. In development you start `schedule:work` yourself.
- **Due tasks run concurrently.** A failing task is reported through the error handler and the others keep going. Missed minutes (machine off) are skipped, not caught up.

## Steps

### 1. Declare the schedule
`app/src/console/mod.rs` (edit). This file already has a schedule for `inspire`.
```rust
mod inspire;
mod posts_stats;

use laravel::schedule::{self, Schedule};

use crate::models::Post;

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.command("inspire").hourly();

    schedule
        .command("posts:stats --latest 3")
        .every_minute()
        .without_overlapping()
        .append_output_to("storage/logs/posts-stats.log");

    schedule.call(log_post_count).name("log-post-count").every_five_minutes();

    schedule.command("queue:flush --hours=48").daily();
}

async fn log_post_count() -> laravel::Result<()> {
    let posts = Post::query().count().await?;

    tracing::info!(posts, "Post count");

    Ok(())
}
```
- Write `command(...)` the way you'd type it in a terminal. Pass arguments computed at runtime with `.args([...])` so you don't have to worry about escaping.
- `without_overlapping()` skips a new run if the previous one hasn't finished. It uses a cache lock, and the app uses `CACHE_STORE=database`, so the lock is shared across processes.
- `name(...)` is optional for a plain `call`, but required when a `call` uses `without_overlapping` or `on_one_runner`, because the scheduler needs a stable key.
- Command output is discarded by default. `append_output_to` appends it to a file; the `storage/logs` directory already exists.
- `queue:flush --hours=48` deletes failed jobs older than 48 hours, as queues.md suggests.

### 2. (Optional) Schedule a job
If you want the task to run on the queue worker, use `job`. For example, with a job that takes no arguments:
```rust
schedule.job(SendWeeklyDigest).weekly_on(Weekday::Monday, "01:00");
```
- Import `use laravel::schedule::Weekday;`. The `CountPostWords` job from lesson 29 needs a specific `post`, so it isn't a good fit for a recurring schedule.

## Check
```bash
docker compose exec app laravel schedule:list      # each task, its cron expression, and next run (UTC)
docker compose exec app laravel schedule:run       # run the tasks due this minute, once
```
- `schedule:list` shows 4 rows: `inspire` (hourly), `posts:stats` (`* * * * *`), `log-post-count` (`*/5 * * * *`), `queue:flush` (daily).

Run the scheduler continuously, in a separate terminal:
```bash
docker compose exec app laravel schedule:work
```
```bash
tail -f app/storage/logs/posts-stats.log           # a new table every minute
```
- The `Post count posts=…` log line appears every 5 minutes in the terminal running `schedule:work`. The app uses `LOG_CHANNEL=stderr`, and a process started with `docker compose exec` writes to that terminal, not to `docker compose logs`.
- Stop it with Ctrl+C.

## Notes
- **`schedule:work` runs the binary it started with.** After changing the schedule or a command, stop it and start it again; it doesn't rebuild on its own like `nodemon`.
- **To run the scheduler with `docker compose up`**, you can add a separate service using the same image with `command: laravel schedule:work`. The first time, it builds alongside the `app` service on the same `cargo-build` volume, so it starts slower.
- **In production**, pick one of two approaches:
  - Cron calling the built binary: `* * * * * cd /app && ./app schedule:run >> /dev/null 2>&1`.
  - A process or container running `./app schedule:work`.
  Lesson 36 uses one of these.
- **Several servers running the scheduler** each run every task. Add `.on_one_runner()` so only one server runs that task each minute.
- Run only in certain environments: `.environments(["production"])`. Run only within a time window: `.between("08:00", "17:00")`, in UTC.
- If a lock gets stuck after a crash, run `laravel schedule:clear-cache`.
