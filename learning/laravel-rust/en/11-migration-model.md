# Lesson 11: Migrations and models ✅

**Docs:** [migrations.md — Generating migrations](../../../docs/migrations.md#generating-migrations), [schema.md — Column types](../../../docs/schema.md#column-types), [models.md — Declaring models](../../../docs/models.md#declaring-models)
**Commit:** `508be9c`

## Goal
- A `posts` table (title, body) and a `Post` model.

## What we did
| File | Change |
|---|---|
| `app/database/migrations/2026_12_02_172517_create_posts_table.rs` | generated with `make:migration`, added 2 columns |
| `app/src/models/post.rs` (new) | `Post` struct |
| `app/src/models/mod.rs` | `mod post; pub use post::Post;` |

```rust
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("posts", |table| {
            table.id();
            table.string("title");
            table.text("body");
            table.timestamps();
        })
        .await
}
```

```rust
#[model]
pub struct Post {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:migration` | `laravel make:migration create_posts_table` |
| `Schema::create('posts', fn (Blueprint $t) => …)` | `tx.schema().create("posts", \|table\| …)` |
| `class Post extends Model` | `#[model] pub struct Post { … }` |
| dynamic attribute `$post->title` | typed field `post.title: String` |

- **Migrations only go forward:** there's no `down()` and no `migrate:rollback`. To change the schema, write a new migration. Locally, before deploying, you can edit an old migration and run `migrate:fresh`.
- A migration takes `&mut AnyTransaction`, so the whole file runs in one transaction.
- Migrations are compiled into the binary (`build.rs`). Adding a new file means the app has to rebuild.
- `#[model]` derives `Clone`, `Debug`, and `Serialize` for you, so don't derive them again. Use `Option<T>` for nullable columns.
- Each field must match a column in the table. A wrong type fails as soon as the row is read; there's no silent casting like in PHP.

## Handy commands
```bash
docker compose exec app laravel make:migration create_posts_table
docker compose exec app laravel migrate
docker compose exec app laravel migrate:status
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'
```
