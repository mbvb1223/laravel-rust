# Lesson 13: Create form and validation ✅

**Docs:** [validation.md — Typed input](../../../docs/validation.md#typed-input), [validation.md — Saving the input to a model](../../../docs/validation.md#saving-the-input-to-a-model), [inertia.md — Forms](../../../docs/inertia.md#forms), [responses.md — Redirecting to routes](../../../docs/responses.md#redirecting-to-routes)
**Commit:** `ab2ecd0`

## Goal
- The `/posts/create` form sends `POST /posts`, which validates, saves the post, and goes back to `/posts`.

## What we did
| File | Change |
|---|---|
| `app/src/http/handlers/posts.rs` | `NewPost` struct, `create` and `store` handlers |
| `app/src/routes/web.rs` | `GET /posts/create`, `POST /posts` |
| `app/resources/js/pages/Posts/Create.tsx` (new) | Inertia `<Form>` |
| `app/resources/js/pages/Posts/Index.tsx` | "New post" link |

```rust
#[laravel::input(fills = Post)]
#[validate(anyone)]   // lesson 14 changes this to authenticated
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

pub async fn create() -> Page {
    inertia::render("Posts/Create", ())
}

pub async fn store(Valid(input): Valid<NewPost>) -> laravel::Result<Redirect> {
    create!(Post { ..input }).await?;

    Ok(redirect!(index))
}
```

```tsx
<Form action="/posts" method="post">
    {({ errors, processing }) => (
        <>
            <input type="text" name="title" />
            {errors.title && <p>{errors.title}</p>}
            <button type="submit" disabled={processing}>Publish</button>
        </>
    )}
</Form>
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `StorePostRequest` + `rules()` | `#[laravel::input]` struct + `#[validate(...)]` on each field |
| FormRequest `authorize()` | `#[validate(anyone \| authenticated)]`, which you must declare |
| `$request->validated()` | `Valid(input)` |
| `$fillable` | `fills = Post` |
| `redirect()->route('posts.index')` | `redirect!(index)` |

- **`Valid<T>` runs before the handler:** on invalid input, Laravel redirects back with `errors` on its own. `store` never runs, and you don't write an `if`.
- **`fills = Post` blocks mass assignment:** `create!(Post { ..input })` only writes the fields declared in `NewPost`. Unknown fields sent by the user are ignored.
- You don't need type rules like `string` or `integer`, because the Rust field types already guarantee that.
- `Valid<T>` reads the request body, so it has to be the handler's last argument.
- Don't use Axum's `Form<T>` or `Json<T>`: they skip Laravel's error handling.
- Inertia's `<Form>` sends the request without reloading the page and fills `errors` in its render prop.

## Handy commands
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select id, title from posts'
```
