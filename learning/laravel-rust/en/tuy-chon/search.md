# Optional: Full-text search

**Docs:** [search.md — Configuration](../../../../docs/search.md#configuration), [search.md — Making models searchable](../../../../docs/search.md#making-models-searchable), [search.md — Database engine](../../../../docs/search.md#database-engine), [search.md — Searching](../../../../docs/search.md#searching), [search.md — Pagination](../../../../docs/search.md#pagination), [schema.md — Creating indexes](../../../../docs/schema.md#creating-indexes)

## Goal
- The search box on `/posts` searches both post titles and bodies. Bodies are searched by word (full-text) and results are ranked by relevance, replacing the hand-written `LIKE` from lesson 19.

## What's new
| Laravel PHP (Scout) | Laravel for Rust |
|---|---|
| `use Searchable;` in the model | `#[model(searchable)]` + `impl Searchable for Post {}` |
| `toSearchableArray()` | Mark each field: `#[search]`, `#[search(full_text)]` |
| `Post::search($q)->paginate(10)` | `Post::search(&q).paginate(10).await?` |
| `SCOUT_DRIVER=database` | `SEARCH_ENGINE=database` (default) |

- The `database` engine needs no extra service: `#[search]` runs a case-insensitive `LIKE %q%`, and `#[search(full_text)]` runs Postgres full-text search.
- A `full_text` field needs a full-text index in a migration.
- If you later switch to Meilisearch or Typesense, you only change an environment variable; the code stays the same.

## Steps
### 1. Enable the `search` Cargo feature
`app/Cargo.toml` (edit)
```toml
laravel-rust = { version = "0.1", features = ["database-postgres", "redis", "sqs", "search"] }
```

### 2. Full-text index on `body`
```bash
docker compose exec app laravel make:migration add_full_text_index_to_posts_table
```
`app/database/migrations/<timestamp>_add_full_text_index_to_posts_table.rs`
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.full_text(["body"]);
        })
        .await
}
```
```bash
docker compose exec app laravel migrate
```

### 3. Mark up the model
`app/src/models/post.rs` (edit)
```rust
use laravel::search::Searchable;

#[model(searchable)]
pub struct Post {
    pub id: i64,
    pub user_id: i64,
    #[search]
    pub title: String,
    #[search(full_text)]
    pub body: String,
    // remaining fields (cover_path, timestamps, relationships) unchanged
}

impl Searchable for Post {}
```

### 4. Use `Post::search` in `index`
`app/src/http/handlers/posts.rs` (edit, in `index`)
```rust
let posts = match &filters.search {
    Some(terms) => Post::search(terms).with(Post::user).paginate(10).await?,
    None => Post::query()
        .with(Post::user)
        .order_by(Post::created_at.desc())
        .paginate(10)
        .await?
        .with_query_string(),
};
```
- With a search term, results are ranked by relevance. Without one, the newest-first order from lesson 19 stays.
- Both branches return the same paginator type, so the `inertia::render` call and the pagination component from lesson 20 stay unchanged.
- Pagination links from `Post::search` keep the query string on their own (`?search=rust&page=2`).

## Check
```bash
docker compose exec app laravel route:list --path=posts
```
- Go to `/posts?search=rust`: you see posts with "rust" in the title or in the body.
- Search for a word that only appears in a body, such as a word from a seeder-generated body: that post still shows up, whereas lesson 19's search wouldn't find it.

## Notes
- Search queries don't support `like`, `&`, `|`, `!`, or `db::raw!`. To filter or sort by a field, mark it `filterable` or `sortable`, for example `#[search(filterable, sortable)] pub created_at: Timestamp` and then `.latest(Post::created_at)`.
- Postgres full-text search matches **words**, not substrings, so "rus" doesn't match "rust" in `body`. `title` uses `#[search]` (LIKE), so it still matches.
- The `database` engine keeps no separate index, so `search:index` and `search:import` report "nothing to do".
