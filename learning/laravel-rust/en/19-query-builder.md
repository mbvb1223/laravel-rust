# Lesson 19: Query builder: search and ordering

**Docs:** [requests.md — Query string input](../../../docs/requests.md#query-string-input), [models.md — Retrieving models](../../../docs/models.md#retrieving-models), [models.md — Filtering with typed columns](../../../docs/models.md#filtering-with-typed-columns), [models.md — Ordering results](../../../docs/models.md#ordering-results), [queries.md — Combining conditions](../../../docs/queries.md#combining-conditions), [queries.md — Conditional clauses](../../../docs/queries.md#conditional-clauses)

## Goal
- `/posts` gets a search box. Typing `rust` shows only posts with "rust" in the title or body, case-insensitively.
- The list shows the newest posts first.
- The URL keeps the search term (`/posts?search=rust`), so reloading or sharing the link gives the same results.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `$request->query('search')` | `Query(filters): Query<PostFilters>` |
| `Post::where('title', 'like', "%{$term}%")` | `Post::title.contains(term)` |
| `->where(...)->orWhere(...)` | `Post::title.contains(term) \| Post::body.contains(term)` |
| `->when($term, fn ($q) => ...)` | `.filter(Option<Condition>)`: `None` is skipped |
| `->latest()` | `.latest(Post::created_at)` |

- **`#[laravel::query]` + `Query<T>`:** reads **only** the query string, never the body. It's the lenient mode: an `Option<T>` field that's empty or has the wrong type becomes `None`, and the page doesn't fail. Compare `Valid<T>`, the strict mode, which redirects with errors.
- **Typed columns:** `#[model]` generates constants like `Post::title`, `Post::body`, `Post::created_at`, … Comparing with the wrong type (for example `Post::user_id.eq("abc")`) doesn't compile.
- **`contains` escapes `%` and `_`** in user input, so it's safe for a search box. `like(pattern)` treats `%` as a wildcard. On Postgres, both become `ilike` (case-insensitive).
- **Combining conditions:** `&` is AND, `|` is OR, `!` is NOT. Each `.filter(...)` call is wrapped in its own parentheses, so a `|` can't leak past another `filter`'s condition.
- **`filter` takes an `Option`:** `filter(None)` adds no condition, so you don't need an `if`.

## Steps

### 1. The filter struct and the `index` handler
`app/src/http/handlers/posts.rs` (edit)
```rust
use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Post, PostPolicy, User};

#[laravel::query]
#[derive(Serialize)]
pub struct PostFilters {
    #[validate(max_length(100))]
    search: Option<String>,
}

#[laravel::auth::page(home)]
pub async fn index(Query(filters): Query<PostFilters>) -> laravel::Result<Page> {
    let posts = Post::query()
        .filter(
            filters
                .search
                .as_ref()
                .map(|term| Post::title.contains(term) | Post::body.contains(term)),
        )
        .latest(Post::created_at)
        .with(Post::user)
        .get()
        .await?;

    Ok(inertia::render("Posts/Index", props! { posts, filters }))
}
```
- `#[derive(Serialize)]` lets you send `filters` to React, so the search box shows the current term again. `Serialize` isn't in the prelude, so you need `use serde::Serialize;` (the `serde` crate is already in `Cargo.toml`).
- `max_length(100)`: if someone sends a very long term, the field becomes `None`, which shows all posts instead of failing the page.
- `Query<T>` doesn't read the body, so it can go anywhere in the parameter list.

### 2. The search box
`app/resources/js/pages/Posts/Index.tsx` (edit)
```tsx
import { Form, Link, usePage } from '@inertiajs/react';

interface Props {
    posts: Post[];
    filters: { search: string | null };
}

export default function Index({ posts, filters }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {/* header unchanged... */}
            <Form action="/posts" method="get" className="flex gap-2">
                <input
                    type="search"
                    name="search"
                    defaultValue={filters.search ?? ''}
                    placeholder="Search posts"
                    className="w-full rounded border p-2"
                />
                <button type="submit" className="rounded border px-4">
                    Search
                </button>
            </Form>
            {posts.length === 0 && <p className="text-[#706f6c]">No posts found.</p>}
            {/* posts.map unchanged... */}
        </main>
    );
}
```
- With `method="get"`, Inertia puts the form data in the query string (`/posts?search=rust`) instead of sending a body.
- An empty box sends `?search=`. `#[laravel::query]` treats an empty string as `None`, so all posts show again.

## Check
- Open `http://localhost:8686/posts?search=rust`: only posts with "rust"/"Rust" in the title or body remain.
- Open `http://localhost:8686/posts?search=%25` (the `%` character): it doesn't return every post, because `contains` escaped the `%`.
- Create a new post: it's at the top of the list.

## Notes
- To see the SQL the builder generates, the docs have `to_sql()` (doesn't run the query) and query listeners ([queries.md — Debugging](../../../docs/queries.md#debugging), [database.md — Query diagnostics](../../../docs/database.md#query-diagnostics)). On Postgres, `contains` produces `ilike '%rust%'`.
- `like`/`contains` on large columns is slow and can't rank by relevance. For real search, see `db::search` ([queries.md — Full-text search](../../../docs/queries.md#full-text-search)) or the optional lesson [Full-text search](tuy-chon/search.md).
- To share the filtering logic across several places, see Scopes ([models.md — Scopes](../../../docs/models.md#scopes)).
- Lesson 20 paginates this list and has to keep `search` in the links to pages 2, 3, …
