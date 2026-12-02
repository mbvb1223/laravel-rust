# Lesson 31: Console commands

**Docs:** [console.md — Writing commands](../../../docs/console.md#writing-commands), [Arguments and options](../../../docs/console.md#arguments-and-options), [Exit status](../../../docs/console.md#exit-status), [Registering commands](../../../docs/console.md#registering-commands), [Writing output](../../../docs/console.md#writing-output), [models.md — Aggregates](../../../docs/models.md#aggregates), [model-relationships.md — Counting related rows](../../../docs/model-relationships.md#counting-related-rows)

## Goal
- A `laravel posts:stats` command that prints the number of users, posts, and comments, plus a table of the newest posts.
- Know how to declare a command's arguments and options, and how to return a non-zero exit code.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:command PostsStats` | write an `async` function in `src/console/` yourself |
| `protected $signature = 'posts:stats {--latest=5}'` | function parameters + `#[arg(long, default_value_t = 5)]` (clap) |
| `protected $description = '...'` | a `///` doc comment on the function |
| `$this->info()`, `$this->table()` | `console.info()`, `console.table()` |
| `return Command::FAILURE;` | return `Ok(1)` with the type `laravel::Result<u8>` |
| Registered in `routes/console.php` or auto-discovered | auto-discovered; just declare the `mod` |
| `php artisan posts:stats` | `laravel posts:stats` (or `cargo run -- posts:stats`) |

- **Commands live in the app's own binary.** Run the binary with no arguments and it's the web server; give it a command name and it runs that command. `laravel <cmd>` just compiles and calls the binary.
- **The parameter type decides how it's parsed:** `u64`/`String` are required, `Option<T>` is optional, `bool` + `#[arg(long)]` is a `--flag`, `Vec<T>` can repeat.
- **Injected parameters aren't CLI input:** `console: &mut Console`, `Inject<T>`, and `Section<T>` are supplied by the framework. Clap ignores them when parsing.
- **Status and results go to different streams:** `info/warn/error/success` write to stderr, while `line/table` write to stdout. So `laravel posts:stats > out.txt` captures only the table.
- Commands get `config()`, models, and logging just like handlers, but no request or session.

## Steps

### 1. Write the command
`app/src/console/posts_stats.rs` (new)
```rust
use laravel::console::{Console, command};

use crate::models::{Comment, Post, User};

/// Show how many users, posts, and comments the app has.
#[command("posts:stats")]
pub async fn posts_stats(
    /// How many of the newest posts to list.
    #[arg(long, default_value_t = 5)]
    latest: u64,
    /// Exit with status 1 when there are no posts.
    #[arg(long)]
    fail_if_empty: bool,
    console: &mut Console,
) -> laravel::Result<u8> {
    let users = User::query().count().await?;
    let posts = Post::query().count().await?;
    let comments = Comment::query().count().await?;

    if posts == 0 && fail_if_empty {
        console.error("There are no posts.");

        return Ok(1);
    }

    console.info(format!("{users} users, {posts} posts, {comments} comments"));

    let newest = Post::query()
        .with(Post::user)
        .with_count(Post::comments)
        .latest(Post::created_at)
        .limit(latest)
        .get()
        .await?;

    console.table(
        ["ID", "Title", "Author", "Comments"],
        newest.iter().map(|post| {
            [
                post.id.to_string(),
                post.title.clone(),
                post.user.name.clone(),
                post.comments.count().to_string(),
            ]
        }),
    );

    Ok(0)
}
```
- `with_count(Post::comments)` only counts; it doesn't load the comments. Read the count with `post.comments.count()`.
- `limit` takes a `u64`, so `latest` is declared as `u64`.
- Clap turns `fail_if_empty` into the `--fail-if-empty` flag.

### 2. Declare the module
`app/src/console/mod.rs` (edit)
```rust
mod inspire;
mod posts_stats;
```
- A `mod` is all it takes; no registration anywhere else. Struct-based commands (`#[derive(clap::Parser)]`) are different: they must be registered with `with_commands` in `src/app.rs`.

## Check
```bash
docker compose exec app laravel list                  # a "posts" group with posts:stats
docker compose exec app laravel posts:stats --help    # the description comes from the doc comment
docker compose exec app laravel posts:stats
docker compose exec app laravel posts:stats --latest 2
docker compose exec app laravel posts:stats --fail-if-empty; echo "exit=$?"
```
- The first line shows the total users, posts, and comments. Then comes the `ID | Title | Author | Comments` table.
- `--latest 2` lists only the 2 newest posts.
- `exit=0` when the DB has posts. To see `exit=1`, run it against a DB with no posts.

## Notes
- A wrong type, such as `--latest abc`, makes clap report an error before the command runs, much like form validation.
- To ask the user something (`console.ask`, `console.confirm`, `console.password`) or show a progress bar (`console.progress`), see [Prompting for input](../../../docs/console.md#prompting-for-input) and [Showing progress](../../../docs/console.md#showing-progress). The `posts:prune` example in the docs deletes many records with a progress bar.
- When running unattended (cron, CI) with nobody to answer prompts, add `-n` (`--no-interaction`) to use the defaults.
- Lesson 32 runs this same command on a schedule.
