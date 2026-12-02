# Lesson 17: Editing posts (`update!`, `PUT`)

**Docs:** [models.md — Updating models](../../../docs/models.md#updating-models), [authorization.md — Authorizing a form](../../../docs/authorization.md#authorizing-a-form), [authorization.md — Checking abilities](../../../docs/authorization.md#checking-abilities), [routing.md — Available router methods](../../../docs/routing.md#available-router-methods), [inertia.md — Forms](../../../docs/inertia.md#forms), [inertia.md — Redirects](../../../docs/inertia.md#redirects)

## Goal
- The author clicks "Edit" on `/posts`, changes the title and body, clicks Save, and the post is updated.
- Anyone else who opens `/posts/{id}/edit` or sends `PUT /posts/{id}` is blocked with a `403`.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `$post->update($request->validated())` | `update!(post { ..input }).await?` |
| `Route::put('/posts/{post}', ...)` | `route.put("/posts/{post}", posts::update)` |
| `PostPolicy::update(User $user, Post $post)` | `pub fn update(user: &User, post: &Post) -> bool` in `#[policy]` |
| `FormRequest::authorize()` | `#[validate(authorize(PostPolicy::update, route("post")))]` |
| `$this->authorize('update', $post)` | `user.authorize(PostPolicy::update, &post).await?` |

- `update!` only writes the columns that actually changed, plus `updated_at`. If nothing changed, Laravel skips the query. You need `mut post` because after the `await`, the in-memory `post` is updated with the new values.
- There are two ways to check permissions, and this lesson uses both:
  - `edit` (GET): call `user.authorize(...)` in the handler, like lesson 16.
  - `update` (PUT): put `#[validate(authorize(...))]` on the input struct. `route("post")` takes the post from the URL's `{post}` parameter and passes it to the policy. `Valid<EditPost>` checks permission **before** validating, so an unauthorized user gets `403`, not validation errors.
- After a `PUT`, `PATCH`, or `DELETE` request, Laravel turns a `302` redirect into a `303` on its own, so the browser follows it with a `GET`.
- `Valid<T>` reads the request body, so it must be the handler's **last** argument.

## Steps

### 1. Add an `update` ability to the policy
`app/src/models/post.rs` (edit)
```rust
#[policy]
impl PostPolicy {
    pub fn update(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }

    pub fn delete(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }
}
```
- The two functions are identical. To share the logic, put an `owns` helper in a **separate** `impl PostPolicy` block without `#[policy]`. The reason: every function inside a `#[policy]` block is treated as an ability ([authorization.md — Writing policies](../../../docs/authorization.md#writing-policies)).

### 2. Add `edit` and `update` to the handler
`app/src/http/handlers/posts.rs` (edit)
```rust
use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::models::{Post, PostPolicy, User};

// NewPost unchanged...

#[laravel::input(fills = Post)]
#[validate(authorize(PostPolicy::update, route("post")))]
pub struct EditPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

// index, create, store unchanged...

pub async fn edit(user: Authenticated<User>, post: Post) -> laravel::Result<Page> {
    user.authorize(PostPolicy::update, &post).await?;

    Ok(inertia::render("Posts/Edit", props! { post }))
}

pub async fn update(mut post: Post, Valid(input): Valid<EditPost>) -> laravel::Result<Redirect> {
    update!(post { ..input }).await?;

    Ok(redirect!(index))
}

// destroy unchanged...
```
- `EditPost` has the same fields as `NewPost`; only the `#[validate(...)]` line differs. They're separate structs because the authorization rules differ: creating a post only needs a logged-in user, while editing needs the author.
- `fills = Post` restricts `..input` to writing `title` and `body`. If the user also sends `user_id`, it's ignored.

### 3. Register the routes
`app/src/routes/web.rs` (edit, in the `Authenticate` group)
```rust
route.middleware(Authenticate).group(|route| {
    route.get("/posts/create", posts::create);
    route.post("/posts", posts::store);
    route.get("/posts/{post}/edit", posts::edit);
    route.put("/posts/{post}", posts::update);
    route.delete("/posts/{post}", posts::destroy);
    route.post("/logout", sessions::destroy);
});
```

### 4. The Edit page
`app/resources/js/pages/Posts/Edit.tsx` (new)
```tsx
import { Form } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string };
}

export default function Edit({ post }: Props) {
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Edit post</h1>
            <Form action={`/posts/${post.id}`} method="put" className="space-y-4">
                {({ errors, processing }) => (
                    <>
                        <div>
                            <input
                                type="text"
                                name="title"
                                defaultValue={post.title}
                                className="w-full rounded border p-2"
                            />
                            {errors.title && <p className="text-sm text-red-600">{errors.title}</p>}
                        </div>
                        <div>
                            <textarea name="body" defaultValue={post.body} className="w-full rounded border p-2" />
                            {errors.body && <p className="text-sm text-red-600">{errors.body}</p>}
                        </div>
                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-white"
                        >
                            Save
                        </button>
                    </>
                )}
            </Form>
        </main>
    );
}
```
- `method="put"` is a prop of Inertia's `<Form>` component (its `Method` type is `get | post | put | patch | delete`). A plain HTML form can only send `GET`/`POST`; Inertia sends a real `PUT` request.
- Use `defaultValue` instead of `value`, so the inputs stay editable without React state.

### 5. Add an Edit link on the list page
`app/resources/js/pages/Posts/Index.tsx` (edit, replace the Delete button block)
```tsx
{user?.id === post.user_id && (
    <div className="flex gap-4 text-sm">
        <Link href={`/posts/${post.id}/edit`} className="underline">
            Edit
        </Link>
        <Link href={`/posts/${post.id}`} method="delete" as="button" className="text-red-600 underline">
            Delete
        </Link>
    </div>
)}
```

## Check
```bash
docker compose exec app laravel route:list --path=posts
# GET|HEAD  /posts/{post}/edit  posts::edit
# PUT       /posts/{post}       posts::update
```
- Log in as `khien@example.com` / `123456`, open `http://localhost:8686/posts`, click "Edit" on one of Khien's posts, change it, and click Save. You land back on `/posts` with the new content.
- Clear the title and Save: the error appears right under the title field, and what you typed is kept.
- Still logged in as Khien, open `http://localhost:8686/posts/1/edit` (a Test User post): you get a `403` error page.
- Check that `updated_at` changed:
  ```bash
  docker compose exec postgres psql -U postgres -d laravel -c 'select id, title, updated_at from posts order by id'
  ```

## Notes
- Hiding the Edit button only keeps the UI tidy. What actually protects the post is `authorize` in `edit` and `#[validate(authorize(...))]` in `update`.
- Once an app has all 7 CRUD actions, `resource!(posts)` registers every route in one line ([routing.md — Resource routes](../../../docs/routing.md#resource-routes)). This app still writes routes by hand because `index`/`show` are public while the other actions sit in the `Authenticate` group.
- To have the form send only the fields that changed (`PATCH`-style), see `Sometimes<T>` in [models.md — Updating only the fields a request sends](../../../docs/models.md#updating-only-the-fields-a-request-sends).
