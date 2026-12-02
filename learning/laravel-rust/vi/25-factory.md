# Bài 25: Factory và seed dữ liệu lớn

**Docs:** [factories.md — Defining factories](../../../docs/factories.md#defining-factories), [factories.md — Recycling models](../../../docs/factories.md#recycling-models), [factories.md — Inserting many rows](../../../docs/factories.md#inserting-many-rows), [factories.md — Fake data](../../../docs/factories.md#fake-data), [seeding.md — Using model factories](../../../docs/seeding.md#using-model-factories), [migrations.md — Rebuilding the database](../../../docs/migrations.md#rebuilding-the-database)

## Mục tiêu
- `Post::factory()` và `Comment::factory()` sinh dữ liệu giả hợp lệ
- Seeder tạo 6 user, 30 bài, 200 comment chỉ bằng vài dòng
- `laravel migrate:fresh --seed` dựng lại DB demo từ đầu (phân trang ở bài 20 giờ mới có nhiều trang để xem)

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `database/factories/PostFactory.php` | `#[factory(Post)] pub struct PostFactory;` ngay dưới model trong `src/models/post.rs` |
| `definition(): array` | `fn definition(fake: &mut Faker) -> impl IntoCreate<Post>` trả về `create!(Post { .. })` |
| `$this->faker->sentence()` / `fake()->sentence()` | `fake.sentence()` |
| `'user_id' => User::factory()` | `user: User::factory()` |
| `Post::factory()->count(30)->create()` | `Post::factory().count(30).create().await?` |
| `->recycle($users)` | `.recycle(&users)` |
| `php artisan migrate:fresh --seed` | `laravel migrate:fresh --seed` |

- **Factory được kiểm tra lúc compile:** `definition` là một `create!`, nên khi bạn thêm cột bắt buộc vào `posts`, compiler chỉ thẳng vào factory nằm ngay dưới model.
- **`user: User::factory()`:** mỗi bài tự tạo một tác giả mới. Khi bạn truyền user có sẵn (`recycle`, `for_`, override) thì factory bỏ qua phần này, không tạo user thừa.
- **`recycle(&users)`:** dùng lại user có sẵn ở mọi chỗ cần `User` trong cây tạo, kể cả cha của cha (comment → post → user). Truyền `Vec` thì mỗi bản ghi chọn ngẫu nhiên một user.
- **`create()` vs `insert()`:** `create()` trả về model và chạy hook/event; `insert()` ghi hàng loạt bằng multi-row `INSERT`, nhanh hơn nhiều, trả về `()`, không chạy hook/event, và không tự tạo cha được (phải `recycle`/`for_`).
- **State gọi trước `count`:** `User::factory().unverified().count(3)` compile, còn `.count(3).unverified()` thì không.

## Các bước
### 1. Factory cho `Post`
`app/src/models/post.rs` (sửa) — thêm factory **dưới** `PostPolicy` (thứ tự quy ước: model → policy → factory), và bổ sung import:
```rust
use laravel::model::{BelongsTo, Faker, HasMany, IntoCreate, create, factory, model};

// ... struct Post, PostPolicy giữ nguyên ...

#[factory(Post)]
pub struct PostFactory;

impl PostFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Post> {
        create!(Post {
            user: User::factory(),
            title: fake.sentence(),
            body: fake.paragraph(),
        })
    }
}
```
- `HasMany` có sẵn từ bài 24 (`comments`); chỉ thêm `Faker, IntoCreate, create, factory` vào dòng import.
- Không cần khai báo `created_at`/`updated_at`: `create!` tự điền timestamps.

### 2. Factory cho `Comment`
`app/src/models/comment.rs` (sửa) — giả sử `Comment` ở bài 24 có `#[belongs_to] post` và `#[belongs_to] user`:
```rust
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};

use crate::models::{Post, User};

// ... struct Comment giữ nguyên ...

#[factory(Comment)]
pub struct CommentFactory;

impl CommentFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Comment> {
        create!(Comment {
            post: Post::factory(),
            user: User::factory(),
            body: fake.sentence(),
        })
    }
}
```
- Nếu gọi `Comment::factory().create()` một mình, nó tạo 1 post (kèm 1 user tác giả) và 1 user bình luận — tức 2 user. Bước 4 dùng `recycle` để tránh điều đó.

### 3. Re-export factory
`app/src/models/mod.rs` (sửa):
```rust
pub use comment::{Comment, CommentFactory};
pub use post::{Post, PostFactory, PostPolicy};
pub use user::{User, UserFactory};
```

### 4. Viết lại seeder bằng factory
`app/database/seeders/mod.rs` (sửa) — thay 2 `create!(Post { .. })` viết tay bằng factory:
```rust
use laravel::db::seeder;
use laravel::model::{Faker, create};

use crate::models::{Comment, Post, User};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    Faker::seed(42);

    let test_user = create!(User::factory() {
        name: "Test User",
        email: "test@example.com",
    })
    .await?;

    let mut users = User::factory().count(5).create().await?;
    users.push(test_user);

    let posts = Post::factory().count(30).recycle(&users).create().await?;

    Comment::factory()
        .count(200)
        .recycle(&users)
        .recycle(&posts)
        .insert()
        .await?;

    Ok(())
}
```
- `Faker::seed(42)`: mỗi lần seed ra cùng một bộ dữ liệu, dễ so sánh khi debug. Bỏ dòng này nếu muốn dữ liệu khác mỗi lần.
- `without_events` (có sẵn): seeder không bắn model event, nên listener ở bài 28 trở đi sẽ không chạy khi seed.
- Comment dùng `insert()` vì không cần model trả về; post dùng `create()` vì cần `posts` để `recycle`.

### 5. Dựng lại database
```bash
docker compose exec app laravel migrate:fresh --seed
```
- Lệnh này **xoá mọi bảng** rồi chạy lại toàn bộ migration và seeder. User `khien@example.com` và các bài bạn tự tạo sẽ mất.
- Tạo lại tài khoản Khien qua trang `/register` (bài 21).

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select (select count(*) from users) users, (select count(*) from posts) posts, (select count(*) from comments) comments'
```
- Kết quả: `users = 6`, `posts = 30`, `comments = 200` (trước khi bạn đăng ký lại Khien).
- Mở http://localhost:8686/posts: có 3 trang (10 bài/trang), tên tác giả là tên giả do Faker sinh.
- Mở một bài bất kỳ: có vài comment của các user khác nhau.
- Đăng nhập `test@example.com` / `password`: thấy nút Edit/Delete ở bài của Test User.

## Lưu ý
- **Sửa seeder có thể làm sập dev server:** `src/lib.rs` khai báo `database/seeders` là module `seeders`, nên seeder lỗi compile thì cả app không build được. `nodemon` không theo dõi `database/`, nên sửa xong phải `touch app/src/lib.rs` (hoặc `docker compose restart app`).
- **Chạy `db:seed` hai lần sẽ lỗi** vì email `test@example.com` phải unique. Muốn seed lại thì dùng `migrate:fresh --seed`.
- **Muốn dùng `has` thay cho `recycle`:** `User::factory().count(5).has(User::posts, Post::factory().count(6))` cần quan hệ `#[has_many] posts: HasMany<Post>` trên `User` (hiện chưa có).
- **`fake.unique().email()`** chỉ tránh trùng trong bộ nhớ của lần chạy hiện tại, không kiểm tra các dòng đã có trong DB.
- **Test cũng dùng được factory:** `Post::factory().for_(Post::user, &user).create().await?` gọn hơn `create!(Post { user: &user, title: .., body: .. })`.
