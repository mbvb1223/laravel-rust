# Bài 15: Quan hệ `belongs_to` ✅

**Docs:** [schema.md — Changing tables](../../../docs/schema.md#changing-tables), [schema.md — Foreign keys](../../../docs/schema.md#foreign-keys), [schema.md — Changing columns](../../../docs/schema.md#changing-columns), [model-relationships.md — Belongs to](../../../docs/model-relationships.md#belongs-to), [model-relationships.md — Eager loading](../../../docs/model-relationships.md#eager-loading), [models.md — Required columns](../../../docs/models.md#required-columns)
**Commit:** `fa2b80e`

## Mục tiêu
- Mỗi bài có tác giả (`posts.user_id`). Bài mới gắn với user đang đăng nhập, và trang danh sách hiện tên tác giả.

## Đã làm
| File | Thay đổi |
|---|---|
| `…/2026_12_02_175503_add_user_id_to_posts_table.rs` (mới) | thêm cột, gán tác giả cho bài cũ, đổi sang NOT NULL |
| `app/src/models/post.rs` | `user_id` + `#[belongs_to] user` |
| `app/src/http/handlers/posts.rs` | `index` eager load `user`, `store` gắn user |
| `app/database/seeders/mod.rs` | bài trong seeder gắn với Test User |
| `Posts/Index.tsx` | hiện "by {tên}" |

```rust
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
        })
        .await?;

    // Posts written before authors existed are given to the first user.
    tx.query("update posts set user_id = (select min(id) from users)")
        .statement()
        .await?;

    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").change();
        })
        .await
}
```

```rust
let posts = Post::query().with(Post::user).get().await?;

create!(Post { user: &user, ..input }).await?;
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `Schema::table('posts', …)` | `tx.schema().alter("posts", …)` |
| `$table->foreignId('user_id')->constrained()` | `table.foreign_id("user_id").constrained()` |
| `->change()` | `.change()`. Phải ghi lại đủ modifier, thiếu `.nullable()` nghĩa là NOT NULL |
| `public function user() { return $this->belongsTo(User::class); }` | `#[belongs_to] pub user: BelongsTo<User>` |
| `Post::with('user')->get()` | `Post::query().with(Post::user).get().await?` |

- **Thêm cột NOT NULL vào bảng đã có dữ liệu** phải làm 3 bước: thêm cột cho phép null, điền giá trị cho dòng cũ, rồi mới đặt NOT NULL. Không sửa migration `create_posts_table` vì nó đã chạy rồi.
- **`create!` kiểm tra lúc compile:** thiếu `user` thì báo `can't create a Post without user (or user_id)` ngay khi build. Bên PHP phải chạy mới thấy lỗi SQL.
- **Không có lazy loading:** `post.user` chỉ có dữ liệu khi đã gọi `.with(Post::user)`. Vì vậy không bao giờ dính lỗi N+1 query mà không biết.
- `create!(Post { user: &user, … })` tự điền `user_id` từ model.
- Quan hệ có thể null thì dùng `BelongsTo<Option<User>>`.

## Lưu ý
- `nodemon` chỉ theo dõi `src/`, `Cargo.*` và `.env`. Server crash do lỗi trong `database/` (ví dụ seeder) sẽ không tự build lại khi bạn sửa file đó. Khi đó chạy `touch app/src/lib.rs` hoặc `docker compose restart app`.
- `cargo test` chạy cùng lúc với `nodemon` có thể lỗi link (`linking with cc failed`) do hai bên build chung thư mục. Chạy lại là được.

## Lệnh hay dùng
```bash
docker compose exec app laravel make:migration add_user_id_to_posts_table
docker compose exec app laravel migrate
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'
docker compose exec postgres psql -U postgres -d laravel -c 'select id, user_id, title from posts'
```
