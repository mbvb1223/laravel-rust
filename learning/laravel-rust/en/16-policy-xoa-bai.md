# Lesson 16: Policies, deleting posts ✅

**Docs:** [authorization.md — Writing policies](../../../docs/authorization.md#writing-policies), [authorization.md — Checking abilities](../../../docs/authorization.md#checking-abilities), [models.md — Route model binding](../../../docs/models.md#route-model-binding), [models.md — Deleting models](../../../docs/models.md#deleting-models)
**Commit:** `e43ec09`

## Goal
- `DELETE /posts/{post}`: only the author can delete their post; anyone else gets 403.

## What we did
| File | Change |
|---|---|
| `app/src/models/post.rs` | `PostPolicy` with a `delete` ability, right below the model |
| `app/src/models/mod.rs` | `pub use post::{Post, PostPolicy};` |
| `app/src/http/handlers/posts.rs` | `destroy` handler |
| `app/src/routes/web.rs` | `route.delete("/posts/{post}", posts::destroy)` in the `Authenticate` group |
| `Posts/Index.tsx` | Delete button, only shown when `user.id === post.user_id` |

```rust
pub struct PostPolicy;

#[policy]
impl PostPolicy {
    pub fn delete(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }
}
```

```rust
pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    post.delete().await?;

    Ok(redirect!(index))
}
```

```tsx
<Link href={`/posts/${post.id}`} method="delete" as="button">
    Delete
</Link>
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `class PostPolicy { public function delete(User $u, Post $p) }` | `#[policy] impl PostPolicy { pub fn delete(user: &User, post: &Post) -> bool }` |
| `$this->authorize('delete', $post)` | `user.authorize(PostPolicy::delete, &post).await?` |
| `Gate::allows(...)` / `$user->can(...)` | `user.can(PostPolicy::delete, &post).await?` (returns `bool`) |
| `Post $post` (route model binding) | a `post: Post` parameter |

- **Route model binding:** declare `post: Post` and Laravel loads the post from `{post}` in the URL, or returns 404 if it doesn't exist. The parameter name must be the snake_case struct name (`{post}` for `Post`).
- **Pass a function, not a string:** `PostPolicy::delete` is a real function, so a typo doesn't compile. In PHP it's `'delete'`.
- **`authorize` returns an error when denied:** `?` stops the handler and returns 403 "This action is unauthorized.".
- **`post.delete()` takes `self` (a move):** after deleting, Rust won't let you use `post` again.
- App convention: the policy lives in the model's file (model, then policy, then factory) and is re-exported from `mod.rs`.
- **Hiding a button is not authorization:** the Delete button is only hidden in the frontend. What actually blocks the request is `authorize` in the backend. Verified: logged in as `khien`, deleting a Test User post returns 403.
- To let the frontend know the permissions without comparing `user_id` itself, pass the result of `user.can(...)` as props ([authorization.md — Sharing abilities with Inertia](../../../docs/authorization.md#sharing-abilities-with-inertia)).

## Handy commands
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select p.id, p.title, u.name from posts p join users u on u.id = p.user_id'
```
