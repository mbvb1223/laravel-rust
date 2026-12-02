# Lesson 12: List page and seeder ✅

**Docs:** [models.md — Retrieving models](../../../docs/models.md#retrieving-models), [seeding.md — Writing seeders](../../../docs/seeding.md#writing-seeders), [seeding.md — Running seeders](../../../docs/seeding.md#running-seeders)
**Commit:** `ab2ecd0` (shared with lesson 13)

## Goal
- `/posts` loads the posts from Postgres and renders them with React.
- Sample data comes from a seeder.

## What we did
| File | Change |
|---|---|
| `app/src/http/handlers/posts.rs` (new) | `index` handler |
| `app/src/routes/web.rs` | `route.get("/posts", posts::index);` |
| `app/resources/js/pages/Posts/Index.tsx` (new) | post list |
| `app/database/seeders/mod.rs` | 2 posts added to the default seeder |

```rust
pub async fn index() -> laravel::Result<Page> {
    let posts = Post::all().await?;

    Ok(inertia::render("Posts/Index", props! { posts }))
}
```

```rust
#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    create!(Post {
        title: "Hello Rust",
        body: "First post from the seeder.",
    })
    .await?;

    Ok(())
}
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `Post::all()` | `Post::all().await?` |
| `Post::create([...])` | `create!(Post { … }).await?` |
| `DatabaseSeeder::run()` | `#[seeder(default)] async fn database()` |
| `php artisan db:seed` | `laravel db:seed` |

- **`laravel::Result<Page>` and `?`:** a query can fail. `?` returns the error, and the framework turns it into a 500 page.
- **`.await`:** every database operation is async. Without `.await`, the query never runs.
- A seeder is a function marked `#[seeder]`. The function name is the name you use on the CLI (`laravel db:seed posts`). A whole `db:seed` run happens in one transaction.
- `create!` accepts `&str` for `String` fields, because the macro does the conversion.

## Notes
- Running `db:seed` a second time fails, because `test@example.com` must be unique. To start over, use `migrate:fresh --seed`. It wipes the database, including users you created by hand.

## Handy commands
```bash
docker compose exec app laravel db:seed
docker compose exec app laravel migrate:fresh --seed
curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' http://localhost:8686/posts
```
