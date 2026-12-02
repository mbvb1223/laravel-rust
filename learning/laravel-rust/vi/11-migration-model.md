# Bài 11: Migration và model ✅

**Docs:** [migrations.md — Generating migrations](../../../docs/migrations.md#generating-migrations), [schema.md — Column types](../../../docs/schema.md#column-types), [models.md — Declaring models](../../../docs/models.md#declaring-models)
**Commit:** `508be9c`

## Mục tiêu
- Có bảng `posts` (title, body) và model `Post`.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/database/migrations/2026_12_02_172517_create_posts_table.rs` | sinh bằng `make:migration`, thêm 2 cột |
| `app/src/models/post.rs` (mới) | struct `Post` |
| `app/src/models/mod.rs` | `mod post; pub use post::Post;` |

```rust
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("posts", |table| {
            table.id();
            table.string("title");
            table.text("body");
            table.timestamps();
        })
        .await
}
```

```rust
#[model]
pub struct Post {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:migration` | `laravel make:migration create_posts_table` |
| `Schema::create('posts', fn (Blueprint $t) => …)` | `tx.schema().create("posts", \|table\| …)` |
| `class Post extends Model` | `#[model] pub struct Post { … }` |
| thuộc tính động `$post->title` | field có kiểu `post.title: String` |

- **Migration chỉ có chiều đi lên:** không có `down()`, không có `migrate:rollback`. Muốn đổi schema thì viết migration mới. Riêng local trước khi deploy thì có thể sửa migration cũ rồi chạy `migrate:fresh`.
- Migration nhận `&mut AnyTransaction`, nên cả file chạy trong một transaction.
- Migration được compile vào binary (`build.rs`). Thêm file mới thì app phải build lại.
- `#[model]` tự derive `Clone`, `Debug`, `Serialize`, nên không cần derive thêm. Cột nullable thì dùng `Option<T>`.
- Mỗi field phải khớp một cột trong bảng. Kiểu sai thì lỗi ngay khi đọc dữ liệu, không âm thầm ép kiểu như PHP.

## Lệnh hay dùng
```bash
docker compose exec app laravel make:migration create_posts_table
docker compose exec app laravel migrate
docker compose exec app laravel migrate:status
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'
```
