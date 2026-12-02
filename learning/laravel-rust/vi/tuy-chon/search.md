# Tuỳ chọn: Full-text search

**Docs:** [search.md — Configuration](../../../../docs/search.md#configuration), [search.md — Making models searchable](../../../../docs/search.md#making-models-searchable), [search.md — Database engine](../../../../docs/search.md#database-engine), [search.md — Searching](../../../../docs/search.md#searching), [search.md — Pagination](../../../../docs/search.md#pagination), [schema.md — Creating indexes](../../../../docs/schema.md#creating-indexes)

## Mục tiêu
- Ô tìm kiếm ở `/posts` tìm trong cả tiêu đề lẫn nội dung bài. Nội dung tìm theo từ (full-text) và kết quả xếp theo độ liên quan, thay cho `LIKE` tự viết ở bài 19.

## Kiến thức mới
| Laravel PHP (Scout) | Laravel for Rust |
|---|---|
| `use Searchable;` trong model | `#[model(searchable)]` + `impl Searchable for Post {}` |
| `toSearchableArray()` | Đánh dấu từng field: `#[search]`, `#[search(full_text)]` |
| `Post::search($q)->paginate(10)` | `Post::search(&q).paginate(10).await?` |
| `SCOUT_DRIVER=database` | `SEARCH_ENGINE=database` (mặc định) |

- Engine `database` không cần thêm service nào: `#[search]` chạy `LIKE %q%` không phân biệt hoa thường, còn `#[search(full_text)]` chạy full-text search của Postgres.
- Field `full_text` cần một full-text index trong migration.
- Sau này muốn đổi sang Meilisearch hay Typesense thì chỉ cần đổi biến môi trường, code giữ nguyên.

## Các bước
### 1. Bật Cargo feature `search`
`app/Cargo.toml` (sửa)
```toml
laravel-rust = { version = "0.1", features = ["database-postgres", "redis", "sqs", "search"] }
```

### 2. Full-text index cho `body`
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

### 3. Đánh dấu model
`app/src/models/post.rs` (sửa)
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
    // các field còn lại (cover_path, timestamps, quan hệ) giữ nguyên
}

impl Searchable for Post {}
```

### 4. Dùng `Post::search` trong `index`
`app/src/http/handlers/posts.rs` (sửa, trong `index`)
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
- Có từ khoá thì kết quả xếp theo độ liên quan. Không có thì giữ thứ tự mới nhất như bài 19.
- Hai nhánh trả về cùng một kiểu paginator, nên phần `inertia::render` và component phân trang của bài 20 giữ nguyên.
- Link phân trang của `Post::search` tự giữ query string (`?search=rust&page=2`).

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=posts
```
- Vào `/posts?search=rust`: thấy các bài có "rust" trong tiêu đề hoặc trong nội dung.
- Tìm một từ chỉ có trong nội dung, như một từ trong phần body do seeder tạo: bài đó vẫn hiện, còn bài 19 thì không tìm ra.

## Lưu ý
- Search query không hỗ trợ `like`, `&`, `|`, `!` hay `db::raw!`. Muốn lọc hoặc sắp xếp theo field nào thì field đó phải được đánh dấu `filterable` hoặc `sortable`, ví dụ `#[search(filterable, sortable)] pub created_at: Timestamp` rồi `.latest(Post::created_at)`.
- Full-text của Postgres tìm theo **từ** chứ không theo chuỗi con, nên "rus" không khớp với "rust" trong `body`. Còn `title` dùng `#[search]` (LIKE) nên vẫn khớp.
- Engine `database` không giữ index riêng, nên lệnh `search:index` và `search:import` báo "nothing to do".
