# Bài 24: Comments với `has_many`

**Docs:** [model-relationships.md — Has one and has many](../../../docs/model-relationships.md#has-one-and-has-many), [model-relationships.md — Eager loading](../../../docs/model-relationships.md#eager-loading), [model-relationships.md — Nested eager loading](../../../docs/model-relationships.md#nested-eager-loading), [model-relationships.md — Constraining eager loads](../../../docs/model-relationships.md#constraining-eager-loads), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [model-relationships.md — Creating and updating related models](../../../docs/model-relationships.md#creating-related-models), [schema.md — Foreign keys](../../../docs/schema.md#foreign-keys), [routing.md — Nest a resource in its parent's module](../../../docs/routing.md#nested-resources)

## Mục tiêu
- Bảng `comments` (`post_id`, `user_id`, `body`).
- Trang chi tiết bài hiện danh sách comment kèm tên người viết.
- User đã đăng nhập gửi được comment ngay trên trang chi tiết.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `public function comments() { return $this->hasMany(Comment::class); }` | `#[has_many] pub comments: HasMany<Comment>` |
| `$post->load(['user', 'comments.user'])` | `post.load((Post::user, Post::comments.with(Comment::user))).await?` |
| `->with(['comments' => fn ($q) => $q->oldest()])` | `Post::comments.query(\|c\| c.order_by(Comment::created_at.asc()))` |
| `$post->comments()->create([...])` | `create!(post.comments() { user: &user, ..input })` |
| `Route::post('/posts/{post}/comments', ...)` | `route.post("/posts/{post}/comments", post_comments::store)` |

- **Quan hệ là field của struct**, không phải method. Field này không phải cột DB và mặc định chưa có dữ liệu cho tới khi bạn load.
- **Không có lazy loading:** gọi `post.comments` khi chưa `with`/`load` thì không có dữ liệu. Bên PHP lúc này sẽ âm thầm chạy thêm query (N+1).
- **Load lồng nhau:** `Post::comments.with(Comment::user)` load comment rồi load luôn người viết của từng comment, tổng cộng 2 query chứ không phải 1 + N.
- **Tạo qua quan hệ:** `create!(post.comments() { ... })` tự điền `post_id`. `create!` vẫn kiểm tra lúc compile rằng bạn đã truyền `user`.
- **`load` cần `mut`:** handler nhận `mut post: Post`, vì `load` ghi dữ liệu vào chính biến `post`.

## Các bước
### 1. Migration
```bash
docker compose exec app laravel make:migration create_comments_table
```
`app/database/migrations/<timestamp>_create_comments_table.rs` (sửa file vừa sinh)
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("comments", |table| {
            table.id();
            table.foreign_id("post_id").constrained().cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.text("body");
            table.timestamps();
        })
        .await
}
```
```bash
docker compose exec app laravel migrate
```
- `cascade_on_delete()`: xoá bài thì comment của bài đó bị xoá theo, xoá user thì comment của user cũng mất.

### 2. Model `Comment`
`app/src/models/comment.rs` (mới)
```rust
use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;

use crate::models::{Post, User};

#[model]
pub struct Comment {
    pub id: i64,
    pub post_id: i64,
    pub user_id: i64,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub post: BelongsTo<Post>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}
```
`app/src/models/mod.rs` (sửa)
```rust
mod comment;
mod post;
mod user;

pub use comment::Comment;
pub use post::{Post, PostPolicy};
pub use user::{User, UserFactory};
```

### 3. `has_many` trên `Post`
`app/src/models/post.rs` (sửa)
```rust
use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::time::Timestamp;

use crate::models::{Comment, User};

#[model]
pub struct Post {
    pub id: i64,
    pub user_id: i64,
    pub title: String,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<User>,
    #[has_many]
    pub comments: HasMany<Comment>,
}
```
- Khoá ngoại được suy ra từ tên struct cha: `Post` → `post_id` trên bảng `comments`.

### 4. Trang chi tiết load comments
`app/src/http/handlers/posts.rs` (sửa `show` của bài 18)
```rust
use crate::models::{Comment, Post, PostPolicy, User};

pub async fn show(mut post: Post) -> laravel::Result<Page> {
    post.load((
        Post::user,
        Post::comments
            .query(|comments| comments.order_by(Comment::created_at.asc()))
            .with(Comment::user),
    ))
    .await?;

    let share_url = route!(show, &post)?;

    Ok(inertia::render("Posts/Show", props! { post, share_url }))
}
```
- So với bài 18, chỉ phần `load` thay đổi: tải thêm comments cùng người viết.
- Quan hệ đã load sẽ có trong JSON gửi xuống React (`post.comments[].user.name`). Quan hệ chưa load thì bị bỏ khỏi JSON.

### 5. Handler gửi comment
`app/src/http/handlers/post_comments.rs` (mới)
```rust
use laravel::auth::Authenticated;
use laravel::model::create;
use laravel::prelude::*;

use crate::http::handlers::posts;
use crate::models::{Comment, Post, User};

#[laravel::input(fills = Comment)]
#[validate(authenticated)]
pub struct NewComment {
    #[validate(required, max_length(1000))]
    pub body: String,
}

pub async fn store(
    post: Post,
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Redirect> {
    create!(post.comments() { user: &user, ..input }).await?;

    Ok(redirect!(posts::show, &post))
}
```
`app/src/http/handlers/mod.rs` (sửa): thêm `pub mod post_comments;`.

### 6. Route
`app/src/routes/web.rs` (sửa): thêm vào nhóm `Authenticate`.
```rust
use crate::http::handlers::{hello, post_comments, posts, registrations, sessions, welcome};

// trong route.middleware(...).group(|route| { ... })
        route.post("/posts/{post}/comments", post_comments::store);
```
- `{post}` khớp với tham số `post: Post`, nên route model binding tự load bài, không có thì trả 404.

### 7. Hiện comments và form trên trang chi tiết
`app/resources/js/pages/Posts/Show.tsx` (sửa)
```tsx
import { Form, usePage } from '@inertiajs/react';

interface Comment {
    id: number;
    body: string;
    created_at: string;
    user: { name: string };
}

// thêm vào interface Post của trang:
//     comments: Comment[];
```
Thêm vào cuối nội dung trang, sau phần thân bài:
```tsx
<section className="space-y-4">
    <h2 className="text-lg font-medium">Bình luận ({post.comments.length})</h2>
    {post.comments.map((comment) => (
        <div key={comment.id} className="border-l-2 pl-3">
            <p className="text-sm text-[#706f6c]">{comment.user.name}</p>
            <p>{comment.body}</p>
        </div>
    ))}
    {user && (
        <Form action={`/posts/${post.id}/comments`} method="post" resetOnSuccess className="space-y-2">
            {({ errors, processing }) => (
                <>
                    <textarea name="body" placeholder="Viết bình luận..." className="w-full rounded border p-2" />
                    {errors.body && <p className="text-sm text-red-600">{errors.body}</p>}
                    <button type="submit" disabled={processing} className="rounded bg-[#1b1b18] px-4 py-2 text-white">
                        Gửi
                    </button>
                </>
            )}
        </Form>
    )}
</section>
```
- `user` lấy từ `usePage<SharedProps>().props.auth`, giống cách `Posts/Index.tsx` đang làm. Guest không thấy form.

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c '\d comments'
docker compose exec app laravel route:list --path=comments
docker compose exec postgres psql -U postgres -d laravel -c 'select c.id, c.body, u.name, c.post_id from comments c join users u on u.id = c.user_id'
```
- `\d comments` có 2 khoá ngoại `comments_post_id_foreign` và `comments_user_id_foreign`.
- Đăng nhập, mở một bài, gửi comment: trang tải lại, comment hiện ở cuối danh sách kèm tên bạn, ô nhập trống trở lại.
- Gửi khi để trống: lỗi hiện dưới ô nhập.
- Đăng xuất: vẫn đọc được comment nhưng không thấy form.
- Xoá một bài có comment: comment của bài đó cũng biến mất khỏi bảng `comments` (cascade).

## Lưu ý
- `resetOnSuccess` (xoá trắng form sau khi gửi thành công) là tính năng phía client của Inertia, không nằm trong `docs/` mà ở [Inertia forms documentation](https://inertiajs.com/docs/v3/the-basics/forms). Nếu prop này không chạy với phiên bản bạn đang dùng thì bỏ nó đi, ô nhập chỉ không tự xoá chứ vẫn hoạt động.
- Postgres không tự tạo index cho khoá ngoại. Khi bảng `comments` lớn, thêm `table.index(["post_id", "created_at"])` trong một migration mới để tăng tốc load comments theo bài.
- Docs còn một cách tổ chức khác: module lồng `posts::comments` (file `src/http/handlers/posts/comments.rs`) và đăng ký bằng `resource!(posts::comments)` ([routing.md — Nested resources](../../../docs/routing.md#nested-resources)). Ở đây dùng module `post_comments` và route viết tay, vì chỉ có một action `store`.
- Chỉ muốn hiện số comment trên trang danh sách mà không load hết comment: `Post::query().with_count(Post::comments)`, đọc bằng `post.comments.count()` hoặc `comments_count` trong JSON ([Counting related rows](../../../docs/model-relationships.md#counting-related-rows)).
