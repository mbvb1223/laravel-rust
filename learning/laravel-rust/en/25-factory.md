# Lesson 25: Factories and bulk seeding

**Docs:** [factories.md — Defining factories](../../../docs/factories.md#defining-factories), [factories.md — Recycling models](../../../docs/factories.md#recycling-models), [factories.md — Inserting many rows](../../../docs/factories.md#inserting-many-rows), [factories.md — Fake data](../../../docs/factories.md#fake-data), [seeding.md — Using model factories](../../../docs/seeding.md#using-model-factories), [migrations.md — Rebuilding the database](../../../docs/migrations.md#rebuilding-the-database)

## Goal
- `Post::factory()` and `Comment::factory()` generate valid fake data
- The seeder creates 6 users, 30 posts, 200 comments in a few lines
- `laravel migrate:fresh --seed` rebuilds the demo DB from scratch (lesson 20's pagination finally has several pages to browse)

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `database/factories/PostFactory.php` | `#[factory(Post)] pub struct PostFactory;` right below the model in `src/models/post.rs` |
| `definition(): array` | `fn definition(fake: &mut Faker) -> impl IntoCreate<Post>` returning `create!(Post { .. })` |
| `$this->faker->sentence()` / `fake()->sentence()` | `fake.sentence()` |
| `'user_id' => User::factory()` | `user: User::factory()` |
| `Post::factory()->count(30)->create()` | `Post::factory().count(30).create().await?` |
| `->recycle($users)` | `.recycle(&users)` |
| `php artisan migrate:fresh --seed` | `laravel migrate:fresh --seed` |

- **Factories are checked at compile time:** `definition` is a `create!`, so when you add a required column to `posts`, the compiler points straight at the factory under the model.
- **`user: User::factory()`:** each post creates a new author. When you pass an existing user (`recycle`, `for_`, an override), the factory skips this and doesn't create extra users.
- **`recycle(&users)`:** reuses existing users anywhere a `User` is needed in the creation tree, including grandparents (comment → post → user). Pass a `Vec` and each record picks a random user.
- **`create()` vs `insert()`:** `create()` returns models and runs hooks/events; `insert()` writes in bulk with a multi-row `INSERT`, much faster, returns `()`, runs no hooks/events, and can't create parents by itself (you must `recycle`/`for_`).
- **States go before `count`:** `User::factory().unverified().count(3)` compiles, `.count(3).unverified()` doesn't.

## Steps
### 1. A factory for `Post`
`app/src/models/post.rs` (edit) — add the factory **below** `PostPolicy` (convention: model → policy → factory), and extend the imports:
```rust
use laravel::model::{BelongsTo, Faker, HasMany, IntoCreate, create, factory, model};

// ... struct Post, PostPolicy unchanged ...

#[factory(Post)]
pub struct PostFactory;

impl PostFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Post> {
        create!(Post {
            user: User::factory(),
            title: fake.sentence(),
            body: fake.paragraph(),
        })
    }
}
```
- `HasMany` is already there from lesson 24 (`comments`); just add `Faker, IntoCreate, create, factory` to the import line.
- No need to declare `created_at`/`updated_at`: `create!` fills timestamps for you.

### 2. A factory for `Comment`
`app/src/models/comment.rs` (edit) — assuming lesson 24's `Comment` has `#[belongs_to] post` and `#[belongs_to] user`:
```rust
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};

use crate::models::{Post, User};

// ... struct Comment unchanged ...

#[factory(Comment)]
pub struct CommentFactory;

impl CommentFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Comment> {
        create!(Comment {
            post: Post::factory(),
            user: User::factory(),
            body: fake.sentence(),
        })
    }
}
```
- Calling `Comment::factory().create()` on its own creates 1 post (with 1 author) and 1 commenter — i.e. 2 users. Step 4 uses `recycle` to avoid that.

### 3. Re-export the factories
`app/src/models/mod.rs` (edit):
```rust
pub use comment::{Comment, CommentFactory};
pub use post::{Post, PostFactory, PostPolicy};
pub use user::{User, UserFactory};
```

### 4. Rewrite the seeder with factories
`app/database/seeders/mod.rs` (edit) — replace the two hand-written `create!(Post { .. })` calls with factories:
```rust
use laravel::db::seeder;
use laravel::model::{Faker, create};

use crate::models::{Comment, Post, User};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    Faker::seed(42);

    let test_user = create!(User::factory() {
        name: "Test User",
        email: "test@example.com",
    })
    .await?;

    let mut users = User::factory().count(5).create().await?;
    users.push(test_user);

    let posts = Post::factory().count(30).recycle(&users).create().await?;

    Comment::factory()
        .count(200)
        .recycle(&users)
        .recycle(&posts)
        .insert()
        .await?;

    Ok(())
}
```
- `Faker::seed(42)`: every seed produces the same data set, which makes debugging comparisons easier. Remove it if you want different data each time.
- `without_events` (already there): the seeder fires no model events, so listeners from lesson 28 onward won't run while seeding.
- Comments use `insert()` because the returned models aren't needed; posts use `create()` because `posts` is needed for `recycle`.

### 5. Rebuild the database
```bash
docker compose exec app laravel migrate:fresh --seed
```
- This **drops every table**, then reruns all migrations and the seeder. The `khien@example.com` user and any posts you created yourself will be gone.
- Recreate the Khien account through the `/register` page (lesson 21).

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select (select count(*) from users) users, (select count(*) from posts) posts, (select count(*) from comments) comments'
```
- Result: `users = 6`, `posts = 30`, `comments = 200` (before you register Khien again).
- Open http://localhost:8686/posts: 3 pages (10 posts per page), author names are fake names from Faker.
- Open any post: it has a few comments from different users.
- Log in as `test@example.com` / `password`: Edit/Delete buttons appear on Test User's posts.

## Notes
- **Editing the seeder can crash the dev server:** `src/lib.rs` declares `database/seeders` as the `seeders` module, so a seeder that fails to compile breaks the whole app build. `nodemon` doesn't watch `database/`, so after fixing it run `touch app/src/lib.rs` (or `docker compose restart app`).
- **Running `db:seed` twice fails** because the `test@example.com` email must be unique. To reseed, use `migrate:fresh --seed`.
- **To use `has` instead of `recycle`:** `User::factory().count(5).has(User::posts, Post::factory().count(6))` needs a `#[has_many] posts: HasMany<Post>` relationship on `User` (not there yet).
- **`fake.unique().email()`** only avoids duplicates within the current run's memory; it doesn't check rows already in the DB.
- **Tests can use factories too:** `Post::factory().for_(Post::user, &user).create().await?` is shorter than `create!(Post { user: &user, title: .., body: .. })`.
