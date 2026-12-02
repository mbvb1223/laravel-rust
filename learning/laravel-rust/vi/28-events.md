# Bài 28: Events và listeners

**Docs:** [events.md — Defining events](../../../docs/events.md#defining-events), [events.md — Defining listeners](../../../docs/events.md#defining-listeners), [events.md — Discovering tagged listeners](../../../docs/events.md#discovering-tagged-listeners), [events.md — Dispatching events](../../../docs/events.md#dispatching-events), [events.md — Failures](../../../docs/events.md#failures-and-cancellation), [events.md — Background dispatch](../../../docs/events.md#background-dispatch), [events.md — Database transactions](../../../docs/events.md#database-transactions), [models.md — Events](../../../docs/models.md#events)

## Mục tiêu
- Mỗi khi có comment mới, handler bắn event `CommentCreated`, một listener ghi log
- Một listener khác nghe **model event** `Updated<Post>` và ghi log khi tiêu đề bài bị đổi — không cần sửa handler nào
- Hiểu listener chạy lúc nào, lỗi trong listener ảnh hưởng request ra sao

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:event CommentCreated` | struct `#[derive(Event)]` trong `src/events/mod.rs` |
| `php artisan make:listener` + đăng ký/auto-discovery | `#[listener] pub async fn ...(event: Event<T>)` trong `src/listeners/`, tự được phát hiện |
| `CommentCreated::dispatch(...)` / `event(new ...)` | `CommentCreated { .. }.dispatch().await?` |
| Eloquent `created`/`updated` event, Observer | `Created<M>`, `Updated<M>`, `Deleted<M>` từ `laravel::model` |
| `$model->getOriginal('title')`, `wasChanged('title')` | `event.changes.old(Post::title)`, `event.changes.has(Post::title)` |
| Listener `implements ShouldQueue` | `#[listener(queued)]` — bài 29 |

- **Event là struct giữ dữ liệu sở hữu** (`i64`, `String`…), không mượn (`&str`) từ request, vì listener có thể chạy sau khi request xong.
- **Listener được phát hiện tự động** trong crate `app`, miễn module chứa nó được khai báo trong `src/lib.rs` (`pub mod listeners;` đã có).
- **`dispatch().await` chạy listener tuần tự và đợi tất cả xong.** Một listener trả lỗi thì các listener sau bị bỏ qua và `dispatch` trả lỗi đó; `?` biến nó thành lỗi `500` cho request.
- **Trong transaction**, listener đợi transaction commit mới chạy; rollback thì event bị huỷ. Ngoài transaction thì chạy ngay.
- **Model event bắn sau mỗi lần ghi một model** (`create!`, `update!`, `delete()`); ghi hàng loạt (`insert()`, update/delete trên query) thì không. Seeder có `without_events` nên `migrate:fresh --seed` không kích hoạt listener.

## Các bước
### 1. Định nghĩa event
`app/src/events/mod.rs` (sửa) — thêm cạnh `ExampleEvent`:
```rust
#[derive(Event)]
pub struct CommentCreated {
    pub comment_id: i64,
    pub post_id: i64,
    pub user_id: i64,
}
```
- Chỉ mang id: listener cần thêm gì thì tự query. Bài 30 sẽ dùng `post_id` để tìm tác giả và gửi thông báo.

### 2. Listener cho event của bạn
`app/src/listeners/mod.rs` (sửa):
```rust
use laravel::event::{Event, listener};

use crate::events::{CommentCreated, ExampleEvent};

#[listener]
pub async fn log_comment(event: Event<CommentCreated>) {
    tracing::info!(
        comment.id = event.comment_id,
        post.id = event.post_id,
        user.id = event.user_id,
        "Comment created"
    );
}
```
- Tham số đầu tiên `Event<CommentCreated>` cho Laravel biết listener này nghe event nào; `event.comment_id` đọc được trực tiếp vì `Event<T>` deref ra `T`.
- Listener trả `()` hoặc `laravel::Result<()>`. Cái nào có thể lỗi (query, gửi mail…) thì trả `Result`.

### 3. Bắn event từ handler
`app/src/http/handlers/post_comments.rs` (sửa) — trong `store` (bài 24), lấy comment vừa tạo rồi dispatch:
```rust
use crate::events::CommentCreated;

pub async fn store(
    Authenticated(user): Authenticated<User>,
    post: Post,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Redirect> {
    let comment = create!(Comment { post: &post, user: &user, ..input }).await?;

    CommentCreated {
        comment_id: comment.id,
        post_id: post.id,
        user_id: user.id,
    }
    .dispatch()
    .await?;

    Ok(redirect!(posts::show, &post))
}
```
- Tên struct input và dòng redirect có thể khác ở bài 24 của bạn — chỉ cần gán `let comment = ...` và thêm khối `CommentCreated { .. }.dispatch().await?`.

### 4. Listener cho model event
Không cần dispatch gì: Laravel tự bắn `Updated<Post>` sau mỗi `update!(post { .. })`.

`app/src/listeners/mod.rs` (sửa) — thêm:
```rust
use laravel::model::Updated;

use crate::models::Post;

#[listener]
pub async fn log_post_rename(event: Event<Updated<Post>>) {
    if event.changes.has(Post::title) {
        let old: &str = event.changes.old(Post::title);

        tracing::info!(
            post.id = event.model.id,
            old_title = old,
            new_title = event.model.title.as_str(),
            "Post renamed"
        );
    }
}
```
- `event.model` là bài sau khi cập nhật; `event.changes` cho biết cột nào đổi và giá trị cũ.
- Tương tự có `Created<Post>` và `Deleted<Post>`.

### 5. (Tuỳ chọn) Dọn ví dụ mẫu
`ExampleEvent` và `handle_example` không được dùng ở đâu. Có thể xoá cả hai và bỏ `ExampleEvent` khỏi dòng `use` ở bước 2.

## Kiểm tra
```bash
docker compose logs -f app | grep -E 'Comment created|Post renamed'
```
- Đăng nhập, mở một bài, gửi comment → log có `Comment created comment.id=.. post.id=.. user.id=..`, kèm `request{... path=/posts/../comments ...}`.
- Sửa tiêu đề một bài của bạn → `Post renamed post.id=.. old_title=".." new_title=".."`. Sửa chỉ nội dung (giữ tiêu đề) → không có dòng này.
- `docker compose exec app laravel migrate:fresh --seed` → **không** có dòng log nào từ hai listener (seeder `without_events`, và comment seed bằng `insert()`).

## Lưu ý
- **Listener lỗi làm hỏng request:** vì `dispatch().await?`. Nếu side effect không quan trọng bằng việc lưu comment, đổi thành:
  ```rust
  if let Err(error) = event.dispatch().await {
      laravel::report(error);
  }
  ```
- **Không muốn request phải đợi listener:** `.dispatch_background()?` (không `.await`) chạy listener trong task nền của cùng process. Nhưng nó chỉ nằm trong bộ nhớ, crash là mất, không retry — việc quan trọng thì dùng queued listener (bài 29).
- **Đừng vừa `#[listener]` vừa `events.listen(...)` trong `src/app.rs`** cho cùng một hàm — listener sẽ chạy hai lần.
- **`nodemon` restart cả server và queue worker** khi bạn sửa `src/`, nên listener mới có hiệu lực ngay sau khi build xong.
