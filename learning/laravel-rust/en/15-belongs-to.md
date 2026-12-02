# Lesson 15: The `belongs_to` relationship ✅

**Docs:** [schema.md — Changing tables](../../../docs/schema.md#changing-tables), [schema.md — Foreign keys](../../../docs/schema.md#foreign-keys), [schema.md — Changing columns](../../../docs/schema.md#changing-columns), [model-relationships.md — Belongs to](../../../docs/model-relationships.md#belongs-to), [model-relationships.md — Eager loading](../../../docs/model-relationships.md#eager-loading), [models.md — Required columns](../../../docs/models.md#required-columns)
**Commit:** `fa2b80e`

## Goal
- Every post has an author (`posts.user_id`). New posts belong to the logged-in user, and the list page shows the author's name.

## What we did
| File | Change |
|---|---|
| `…/2026_12_02_175503_add_user_id_to_posts_table.rs` (new) | adds the column, assigns an author to old posts, switches to NOT NULL |
| `app/src/models/post.rs` | `user_id` + `#[belongs_to] user` |
| `app/src/http/handlers/posts.rs` | `index` eager loads `user`, `store` attaches the user |
| `app/database/seeders/mod.rs` | seeded posts belong to Test User |
| `Posts/Index.tsx` | shows "by {name}" |

```rust
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
        })
        .await?;

    // Posts written before authors existed are given to the first user.
    tx.query("update posts set user_id = (select min(id) from users)")
        .statement()
        .await?;

    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").change();
        })
        .await
}
```

```rust
let posts = Post::query().with(Post::user).get().await?;

create!(Post { user: &user, ..input }).await?;
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `Schema::table('posts', …)` | `tx.schema().alter("posts", …)` |
| `$table->foreignId('user_id')->constrained()` | `table.foreign_id("user_id").constrained()` |
| `->change()` | `.change()`. Repeat every modifier; leaving out `.nullable()` means NOT NULL |
| `public function user() { return $this->belongsTo(User::class); }` | `#[belongs_to] pub user: BelongsTo<User>` |
| `Post::with('user')->get()` | `Post::query().with(Post::user).get().await?` |

- **Adding a NOT NULL column to a table that already has rows** takes 3 steps: add the column as nullable, fill in the old rows, then make it NOT NULL. We don't edit the `create_posts_table` migration because it has already run.
- **`create!` is checked at compile time:** leaving out `user` fails the build with `can't create a Post without user (or user_id)`. In PHP you'd only see the SQL error at runtime.
- **No lazy loading:** `post.user` only has data after `.with(Post::user)`. So you can never hit an N+1 query without noticing.
- `create!(Post { user: &user, … })` fills `user_id` from the model.
- Use `BelongsTo<Option<User>>` for a relationship that can be null.

## Notes
- `nodemon` only watches `src/`, `Cargo.*`, and `.env`. If the server crashes because of a file in `database/` (a seeder, say), fixing that file won't trigger a rebuild. Run `touch app/src/lib.rs` or `docker compose restart app`.
- Running `cargo test` while `nodemon` is building can fail at link time (`linking with cc failed`) because both build into the same directory. Run it again.

## Handy commands
```bash
docker compose exec app laravel make:migration add_user_id_to_posts_table
docker compose exec app laravel migrate
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'
docker compose exec postgres psql -U postgres -d laravel -c 'select id, user_id, title from posts'
```
