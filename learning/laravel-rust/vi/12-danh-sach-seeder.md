# Bài 12: Trang danh sách và seeder ✅

**Docs:** [models.md — Retrieving models](../../../docs/models.md#retrieving-models), [seeding.md — Writing seeders](../../../docs/seeding.md#writing-seeders), [seeding.md — Running seeders](../../../docs/seeding.md#running-seeders)
**Commit:** `ab2ecd0` (chung với bài 13)

## Mục tiêu
- `/posts` lấy danh sách bài từ Postgres và hiển thị bằng React.
- Có dữ liệu mẫu từ seeder.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/http/handlers/posts.rs` (mới) | handler `index` |
| `app/src/routes/web.rs` | `route.get("/posts", posts::index);` |
| `app/resources/js/pages/Posts/Index.tsx` (mới) | danh sách bài |
| `app/database/seeders/mod.rs` | thêm 2 bài trong seeder mặc định |

```rust
pub async fn index() -> laravel::Result<Page> {
    let posts = Post::all().await?;

    Ok(inertia::render("Posts/Index", props! { posts }))
}
```

```rust
#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    create!(Post {
        title: "Hello Rust",
        body: "First post from the seeder.",
    })
    .await?;

    Ok(())
}
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `Post::all()` | `Post::all().await?` |
| `Post::create([...])` | `create!(Post { … }).await?` |
| `DatabaseSeeder::run()` | `#[seeder(default)] async fn database()` |
| `php artisan db:seed` | `laravel db:seed` |

- **`laravel::Result<Page>` và `?`:** query có thể lỗi. `?` trả lỗi ra ngoài, framework biến nó thành trang 500.
- **`.await`:** mọi thao tác với DB đều là async. Thiếu `.await` thì query không chạy.
- Seeder là một hàm có `#[seeder]`. Tên hàm chính là tên dùng trong CLI (`laravel db:seed posts`). Cả lần `db:seed` chạy trong một transaction.
- `create!` nhận `&str` cho field kiểu `String`, vì macro tự gọi chuyển đổi.

## Lưu ý
- Chạy `db:seed` lần hai sẽ lỗi, vì `test@example.com` phải unique. Muốn làm lại từ đầu thì dùng `migrate:fresh --seed`. Lệnh này xoá sạch DB, kể cả các user tạo tay.

## Lệnh hay dùng
```bash
docker compose exec app laravel db:seed
docker compose exec app laravel migrate:fresh --seed
curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' http://localhost:8686/posts
```
