# Lesson 24: Comments with has_many

**Docs:** [model-relationships.md — Has one and has many](../../../docs/model-relationships.md#has-one-and-has-many), [model-relationships.md — Eager loading](../../../docs/model-relationships.md#eager-loading), [model-relationships.md — Nested eager loading](../../../docs/model-relationships.md#nested-eager-loading), [model-relationships.md — Constraining eager loads](../../../docs/model-relationships.md#constraining-eager-loads), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [model-relationships.md — Creating and updating related models](../../../docs/model-relationships.md#creating-related-models), [schema.md — Foreign keys](../../../docs/schema.md#foreign-keys), [routing.md — Nest a resource in its parent's module](../../../docs/routing.md#nested-resources)

## Goal
- A `comments` table (`post_id`, `user_id`, `body`).
- The post detail page lists comments with each author's name.
- Logged-in users can post a comment right on the detail page.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `public function comments() { return $this->hasMany(Comment::class); }` | `#[has_many] pub comments: HasMany<Comment>` |
| `$post->load(['user', 'comments.user'])` | `post.load((Post::user, Post::comments.with(Comment::user))).await?` |
| `->with(['comments' => fn ($q) => $q->oldest()])` | `Post::comments.query(\|c\| c.order_by(Comment::created_at.asc()))` |
| `$post->comments()->create([...])` | `create!(post.comments() { user: &user, ..input })` |
| `Route::post('/posts/{post}/comments', ...)` | `route.post("/posts/{post}/comments", post_comments::store)` |

- **A relationship is a struct field**, not a method. The field isn't a DB column and holds no data until you load it.
- **No lazy loading:** reading `post.comments` without `with`/`load` gives you no data. In PHP this would silently run extra queries (N+1).
- **Nested loading:** `Post::comments.with(Comment::user)` loads the comments and then each comment's author, 2 queries total instead of 1 + N.
- **Creating through a relationship:** `create!(post.comments() { ... })` fills `post_id` for you. `create!` still checks at compile time that you passed `user`.
- **`load` needs `mut`:** the handler takes `mut post: Post`, because `load` writes data into the `post` variable itself.

## Steps
### 1. Migration
```bash
docker compose exec app laravel make:migration create_comments_table
```
`app/database/migrations/<timestamp>_create_comments_table.rs` (edit the generated file)
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("comments", |table| {
            table.id();
            table.foreign_id("post_id").constrained().cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.text("body");
            table.timestamps();
        })
        .await
}
```
```bash
docker compose exec app laravel migrate
```
- `cascade_on_delete()`: deleting a post deletes its comments, and deleting a user deletes that user's comments.

### 2. The `Comment` model
`app/src/models/comment.rs` (new)
```rust
use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;

use crate::models::{Post, User};

#[model]
pub struct Comment {
    pub id: i64,
    pub post_id: i64,
    pub user_id: i64,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub post: BelongsTo<Post>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}
```
`app/src/models/mod.rs` (edit)
```rust
mod comment;
mod post;
mod user;

pub use comment::Comment;
pub use post::{Post, PostPolicy};
pub use user::{User, UserFactory};
```

### 3. `has_many` on `Post`
`app/src/models/post.rs` (edit)
```rust
use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::time::Timestamp;

use crate::models::{Comment, User};

#[model]
pub struct Post {
    pub id: i64,
    pub user_id: i64,
    pub title: String,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<User>,
    #[has_many]
    pub comments: HasMany<Comment>,
}
```
- The foreign key is inferred from the parent struct's name: `Post` → `post_id` on the `comments` table.

### 4. Load comments on the detail page
`app/src/http/handlers/posts.rs` (edit `show` from lesson 18)
```rust
use crate::models::{Comment, Post, PostPolicy, User};

pub async fn show(mut post: Post) -> laravel::Result<Page> {
    post.load((
        Post::user,
        Post::comments
            .query(|comments| comments.order_by(Comment::created_at.asc()))
            .with(Comment::user),
    ))
    .await?;

    let share_url = route!(show, &post)?;

    Ok(inertia::render("Posts/Show", props! { post, share_url }))
}
```
- Compared with lesson 18, only the `load` part changes: it also loads comments with their authors.
- Loaded relationships are included in the JSON sent to React (`post.comments[].user.name`). Relationships that weren't loaded are left out of the JSON.

### 5. Handler for posting a comment
`app/src/http/handlers/post_comments.rs` (new)
```rust
use laravel::auth::Authenticated;
use laravel::model::create;
use laravel::prelude::*;

use crate::http::handlers::posts;
use crate::models::{Comment, Post, User};

#[laravel::input(fills = Comment)]
#[validate(authenticated)]
pub struct NewComment {
    #[validate(required, max_length(1000))]
    pub body: String,
}

pub async fn store(
    post: Post,
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Redirect> {
    create!(post.comments() { user: &user, ..input }).await?;

    Ok(redirect!(posts::show, &post))
}
```
`app/src/http/handlers/mod.rs` (edit): add `pub mod post_comments;`.

### 6. Route
`app/src/routes/web.rs` (edit): add it to the `Authenticate` group.
```rust
use crate::http::handlers::{hello, post_comments, posts, registrations, sessions, welcome};

// inside route.middleware(...).group(|route| { ... })
        route.post("/posts/{post}/comments", post_comments::store);
```
- `{post}` matches the `post: Post` parameter, so route model binding loads the post for you and returns 404 if it doesn't exist.

### 7. Show comments and the form on the detail page
`app/resources/js/pages/Posts/Show.tsx` (edit)
```tsx
import { Form, usePage } from '@inertiajs/react';

interface Comment {
    id: number;
    body: string;
    created_at: string;
    user: { name: string };
}

// add to the page's Post interface:
//     comments: Comment[];
```
Add this at the end of the page content, after the post body:
```tsx
<section className="space-y-4">
    <h2 className="text-lg font-medium">Bình luận ({post.comments.length})</h2>
    {post.comments.map((comment) => (
        <div key={comment.id} className="border-l-2 pl-3">
            <p className="text-sm text-[#706f6c]">{comment.user.name}</p>
            <p>{comment.body}</p>
        </div>
    ))}
    {user && (
        <Form action={`/posts/${post.id}/comments`} method="post" resetOnSuccess className="space-y-2">
            {({ errors, processing }) => (
                <>
                    <textarea name="body" placeholder="Viết bình luận..." className="w-full rounded border p-2" />
                    {errors.body && <p className="text-sm text-red-600">{errors.body}</p>}
                    <button type="submit" disabled={processing} className="rounded bg-[#1b1b18] px-4 py-2 text-white">
                        Gửi
                    </button>
                </>
            )}
        </Form>
    )}
</section>
```
- `user` comes from `usePage<SharedProps>().props.auth`, the same way `Posts/Index.tsx` does it. Guests don't see the form.

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c '\d comments'
docker compose exec app laravel route:list --path=comments
docker compose exec postgres psql -U postgres -d laravel -c 'select c.id, c.body, u.name, c.post_id from comments c join users u on u.id = c.user_id'
```
- `\d comments` shows two foreign keys, `comments_post_id_foreign` and `comments_user_id_foreign`.
- Log in, open a post, submit a comment: the page reloads, the comment appears at the end of the list with your name, and the input is empty again.
- Submit it empty: an error appears under the input.
- Log out: you can still read comments but don't see the form.
- Delete a post that has comments: its comments also disappear from the `comments` table (cascade).

## Notes
- `resetOnSuccess` (clear the form after a successful submit) is an Inertia client-side feature. It's not in `docs/` but in the [Inertia forms documentation](https://inertiajs.com/docs/v3/the-basics/forms). If this prop doesn't work with your version, remove it; the input just won't clear itself, everything else still works.
- Postgres doesn't index foreign keys automatically. When `comments` grows, add `table.index(["post_id", "created_at"])` in a new migration to speed up loading comments per post.
- The docs show another layout: a nested module `posts::comments` (file `src/http/handlers/posts/comments.rs`) registered with `resource!(posts::comments)` ([routing.md — Nested resources](../../../docs/routing.md#nested-resources)). Here we use a `post_comments` module and a hand-written route, since there's only one `store` action.
- To show only the comment count on the list page without loading every comment: `Post::query().with_count(Post::comments)`, read with `post.comments.count()` or `comments_count` in the JSON ([Counting related rows](../../../docs/model-relationships.md#counting-related-rows)).
