# Lesson 20: Pagination

**Docs:** [pagination.md — Paginating models](../../../docs/pagination.md#paginating-models), [pagination.md — Customizing pagination URLs](../../../docs/pagination.md#customizing-pagination-urls), [pagination.md — Converting results to JSON](../../../docs/pagination.md#converting-results-to-json), [pagination.md — Rendering links with Inertia](../../../docs/pagination.md#rendering-links-with-inertia), [pagination.md — Paginator methods](../../../docs/pagination.md#paginator-methods), [models.md — Paginating results](../../../docs/models.md#paginating-results)

## Goal
- `/posts` shows 10 posts per page, with `« Previous 1 2 3 Next »` links at the bottom.
- While searching `?search=post`, moving to page 2 keeps the term: `/posts?search=post&page=2`.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `Post::latest()->paginate(10)` | `Post::query().latest(Post::created_at).paginate(10).await?` |
| `->withQueryString()` | `.with_query_string()` |
| `->appends($request->only('search'))` | `.appends(&filters)` |
| `$posts->links()` | Loop over the `posts.links` array in React |
| `simplePaginate(10)` | `simple_paginate(10)` |

- `paginate(n)` reads the `page` parameter from the URL, works out `limit`/`offset`, and runs an extra `count` query to get the total number of pages.
- The result is a `Paginator<Post>`, not a `Vec<Post>`. As JSON, the posts are in `data`, along with `links`, `total`, `current_page`, `last_page`, `next_page_url`, …
- **The order must be stable:** if several posts share the same `created_at`, Postgres may return them in a different order on each query, so a post can show up on both page 1 and page 2. Add a unique column as a tie-breaker: `.order_by(Post::id.desc())`.
- By default, page links only keep `page`; other query parameters are dropped. `appends(&filters)` adds back the `Some` fields of the filter struct (which is why lesson 19 gave `PostFilters` `derive(Serialize)`).
- `with(...)` still eager loads like it does with `get()`: the 10 posts on a page cost exactly one query to fetch their authors.

## Steps

### 1. Create enough data for several pages
There are only a few posts so far. Insert 25 more with the same `created_at`, so you can also see why the tie-breaker is needed:
```bash
docker compose exec postgres psql -U postgres -d laravel -c "
insert into posts (user_id, title, body, created_at, updated_at)
select 1, 'Post ' || n, 'Body of post ' || n, now(), now() from generate_series(1, 25) n"
```
- Lesson 25 does this properly with a factory and a seeder.

### 2. Paginate in the handler
`app/src/http/handlers/posts.rs` (edit `index`)
```rust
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
        .order_by(Post::id.desc())
        .with(Post::user)
        .paginate(10)
        .await?
        .appends(&filters);

    Ok(inertia::render("Posts/Index", props! { posts, filters }))
}
```
- `appends` takes the whole struct and skips `None` fields. So without a search, the link is just `/posts?page=2`, with no empty `search=`.

### 3. Render the list and the page links
`app/resources/js/pages/Posts/Index.tsx` (edit)
```tsx
interface PaginationLink {
    url: string | null;
    label: string;
    active: boolean;
}

interface Paginator<T> {
    data: T[];
    links: PaginationLink[];
    total: number;
}

interface Props {
    posts: Paginator<Post>;
    filters: { search: string | null };
}

export default function Index({ posts, filters }: Props) {
    // ...
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {/* header, search box unchanged... */}
            <p className="text-sm text-[#706f6c]">{posts.total} posts</p>
            {posts.data.length === 0 && <p className="text-[#706f6c]">No posts found.</p>}
            {posts.data.map((post) => (
                <article key={post.id}>{/* unchanged... */}</article>
            ))}
            <nav className="flex flex-wrap gap-2 text-sm">
                {posts.links.map((link, index) =>
                    link.url ? (
                        <Link
                            key={index}
                            href={link.url}
                            preserveScroll
                            className={link.active ? 'font-bold' : 'underline'}
                            dangerouslySetInnerHTML={{ __html: link.label }}
                        />
                    ) : (
                        <span
                            key={index}
                            className="text-[#706f6c]"
                            dangerouslySetInnerHTML={{ __html: link.label }}
                        />
                    ),
                )}
            </nav>
        </main>
    );
}
```
- The old `posts.map(...)` becomes `posts.data.map(...)`, and `posts.length` becomes `posts.data.length`.
- The "Previous"/"Next" labels contain HTML entities (`&laquo;`), so they're rendered with `dangerouslySetInnerHTML`. That's what the docs show, and it's safe because the server builds the labels, not user input.
- `link.url` is `null` for the `...` cells, and for Previous/Next on the first/last page.

## Check
- Open `http://localhost:8686/posts`: you see 10 posts, a "31 posts" line (the number depends on your data), and page links at the bottom.
- Go to pages 2 and 3: no post repeats across pages.
- Try removing the `.order_by(Post::id.desc())` line and reloading pages 1 and 2 a few times: the same "Post N" may show up on both. Then add the line back.
- Search for `post`, then click page 2: the URL is `/posts?search=post&page=2`.
- Look at the JSON React receives:
  ```bash
  curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' 'http://localhost:8686/posts?page=2' \
    | python3 -c 'import sys, json; p = json.load(sys.stdin)["props"]["posts"]; print(p["current_page"], p["last_page"], p["total"], p["next_page_url"])'
  ```

## Notes
- Once other pages need pagination, move the `<nav>` block into a shared component, for example `resources/js/components/Pagination.tsx`, as the docs suggest.
- `simple_paginate` skips the `count` query and only has Previous/Next. `cursor_paginate` suits very large tables or infinite scroll ([pagination.md — Infinite scroll](../../../docs/pagination.md#infinite-scroll)).
- To show fewer page numbers around the current page, call `.on_each_side(1)` after `paginate`.
- Clean up the test data from step 1 when you no longer need it:
  ```bash
  docker compose exec postgres psql -U postgres -d laravel -c "delete from posts where title like 'Post %'"
  ```
