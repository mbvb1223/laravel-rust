# Lesson 18: Detail page, URLs with `route!`

**Docs:** [models.md — Route model binding](../../../docs/models.md#route-model-binding), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [routing.md — Linking to routes](../../../docs/routing.md#routes-are-identified-by-their-handlers), [urls.md — URLs for routes](../../../docs/urls.md#urls-for-routes), [urls.md — Models and your own types](../../../docs/urls.md#models-and-your-own-types), [responses.md — Redirecting to routes](../../../docs/responses.md#redirecting-to-routes), [routing.md — Route parameters](../../../docs/routing.md#route-parameters)

## Goal
- `/posts/{id}` shows one post: title, author, body, and a share link. Anyone can view it.
- Clicking a title on `/posts` opens the detail page. After creating or editing a post, you're sent to that post's page.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `route('posts.show', $post)` | `route!(show, &post)?` |
| `redirect()->route('posts.show', $post)` | `redirect!(show, &post)` |
| `$post->load('user')` | `post.load(Post::user).await?` |
| Route name `'posts.show'` (a string) | The handler function itself, `posts::show` |

- **Routes are identified by their handler, not by a name.** `route!(show, &post)` points to the `show` function. Change the URI in `web.rs` and every generated link follows. Delete or rename the handler and the compiler flags every place that uses it, so you never get a dead link like `Route [posts.show] not defined`.
- **`route!` returns `laravel::Result`** because the handler might not have a route registered. In a handler, just use `?`. `redirect!` returns a `Redirect` directly.
- **Absolute URLs:** `route!` builds a full URL with the scheme and host of the current request, for example `http://localhost:8686/posts/7`. Outside a request (queue, console), it uses `APP_URL`.
- **Pass the model instead of the id:** `route!(show, &post)` takes `post.id` for you, or `route_key` if you've changed the key.
- **Use `load` when you already have the model:** route model binding only loads the post itself. To get the author, call `post.load(Post::user)`, because relationships are never lazy-loaded.

## Steps

### 1. The `show` handler and redirecting to the detail page
`app/src/http/handlers/posts.rs` (edit)
```rust
pub async fn show(mut post: Post) -> laravel::Result<Page> {
    post.load(Post::user).await?;

    let share_url = route!(show, &post)?;

    Ok(inertia::render("Posts/Show", props! { post, share_url }))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;

    Ok(redirect!(show, &post))
}

pub async fn update(mut post: Post, Valid(input): Valid<EditPost>) -> laravel::Result<Redirect> {
    update!(post { ..input }).await?;

    Ok(redirect!(show, &post))
}
```
- `create!` returns the new post (with its `id`), so `store` keeps it in `post` to redirect to its page.
- `destroy` still uses `redirect!(index)` because the post is gone and has no detail page.

### 2. A public route
`app/src/routes/web.rs` (edit, **outside** the `Authenticate` group)
```rust
route.get("/posts", posts::index);
route.get("/posts/{post}", posts::show);
```
- `/posts/create` (in the `Authenticate` group) isn't caught by `/posts/{post}`. The router compares URIs segment by segment, and the fixed segment `create` always beats the `{post}` parameter, no matter which route was registered first ([routing.md — Route parameters](../../../docs/routing.md#route-parameters)).
- `/posts/abc` returns `404`, because `abc` doesn't parse as an `i64` (the `Post` primary key).

### 3. The Show page
`app/resources/js/pages/Posts/Show.tsx` (new)
```tsx
import { Link, usePage } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string; user_id: number; user: { name: string } };
    share_url: string;
}

interface SharedProps {
    auth: { user: { id: number } | null };
    [key: string]: unknown;
}

export default function Show({ post, share_url }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <Link href="/posts" className="text-sm underline">
                ← All posts
            </Link>
            <h1 className="text-2xl font-medium">{post.title}</h1>
            <p className="text-sm text-[#706f6c]">by {post.user.name}</p>
            <p className="whitespace-pre-line">{post.body}</p>
            <p className="text-sm text-[#706f6c]">
                Share: <code>{share_url}</code>
            </p>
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
        </main>
    );
}
```

### 4. Turn titles on the list page into links
`app/resources/js/pages/Posts/Index.tsx` (edit)
```tsx
<h2 className="text-lg font-medium">
    <Link href={`/posts/${post.id}`} className="hover:underline">
        {post.title}
    </Link>
</h2>
```

## Check
```bash
docker compose exec app laravel route:list --path=posts
# GET|HEAD  /posts/{post}  posts::show
```
- Open `http://localhost:8686/posts` and click a title. The detail page shows `Share: http://localhost:8686/posts/<id>`.
- Log out and open the detail page again: you can still view it, but the Edit/Delete buttons are gone.
- Create a new post: after Publish, you go straight to that post's page.
- Open `http://localhost:8686/posts/99999`: a `404` error page.

## Notes
- In TSX, URLs are still written by hand (`/posts/${post.id}`), because the docs have no route helper for the frontend. For a single source of URLs, build them with `route!` in the handler and pass them down as props, like `share_url` above.
- `route!` accepts named parameters: any that don't match a `{placeholder}` become the query string, for example `route!(index, page = 2)?` gives `/posts?page=2` ([urls.md — Route parameters](../../../docs/urls.md#route-parameters)). Lesson 20 uses this.
- If both `Index` and `Show` need the current user, you can move the `SharedProps` interface into a shared file (for example `resources/js/types.ts`). The docs don't prescribe a location.
