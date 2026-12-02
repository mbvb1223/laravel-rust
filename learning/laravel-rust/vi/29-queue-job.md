# Bài 29: Queue và job

**Docs:** [queues.md — Creating jobs](../../../docs/queues.md#creating-jobs), [Models in jobs](../../../docs/queues.md#models-in-jobs), [Dispatching jobs](../../../docs/queues.md#dispatching-jobs), [Retries and timeouts](../../../docs/queues.md#retries-and-timeouts), [Running the worker](../../../docs/queues.md#running-the-worker), [Failed jobs](../../../docs/queues.md#failed-jobs), [Pausing queues](../../../docs/queues.md#pausing-queues), [events.md — Queued listeners](../../../docs/events.md#queued-listeners), [schema.md — Changing tables](../../../docs/schema.md#changing-tables)

## Mục tiêu
- Tạo hoặc sửa bài xong thì một job chạy nền đếm số từ của bài và lưu vào cột `word_count`.
- Thấy job nằm trong bảng `jobs`, thấy worker xử lý nó, và biết xem lại các job bị fail.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:job CountPostWords` | tự tạo struct trong `src/jobs/`, không cần đăng ký |
| `class CountPostWords implements ShouldQueue` | `#[derive(Queueable)] struct` + `#[job] impl` |
| `public function handle()` | `async fn handle(self) -> laravel::Result<()>` |
| `use SerializesModels;` | field kiểu model (`post: Post`) tự lưu khoá chính, worker load lại khi chạy |
| `CountPostWords::dispatch($post)` | `CountPostWords { post }.dispatch().await?` |
| `public $tries = 3; public $backoff = 10;` | `#[job(tries = 3, backoff = 10.seconds())]` |
| `php artisan queue:work` | `laravel queue:work`, đã chạy sẵn trong `laravel dev` |
| `php artisan queue:failed` / `queue:retry all` | `laravel queue:failed` / `laravel queue:retry all` |

- **Connection và queue:** connection là nơi lưu job. App đang dùng `QUEUE_CONNECTION=database`, tức bảng `jobs` trong Postgres. Queue là một danh sách tên trên connection đó, mặc định là `default`.
- **Job phải serialize được**, vì nó nằm trong DB cho tới khi worker lấy ra. Chỉ chứa dữ liệu thuần hoặc model, không chứa connection hay file handle.
- **Model trong job:** khi dispatch chỉ lưu `id`. Trước khi `handle` chạy, worker load lại bài từ DB nên luôn có dữ liệu mới nhất. Nếu bài đã bị xoá thì worker bỏ job, không báo lỗi.
- **Worker chạy binary cũ cho tới khi restart.** Trong `laravel dev`, `nodemon` tự restart worker khi bạn sửa `src/`. Trên production phải chạy `laravel queue:restart` mỗi lần deploy.
- Không retry gì cả nếu không khai báo: mặc định `tries = 1`.

## Các bước

### 1. Thêm cột `word_count`
```bash
docker compose exec app laravel make:migration add_word_count_to_posts_table
```

`app/database/migrations/<timestamp>_add_word_count_to_posts_table.rs` (sửa file vừa sinh)
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.integer("word_count").default(0);
        })
        .await
}
```
- Có `default(0)` nên các bài cũ không cần backfill như bài 15.

```bash
docker compose exec app laravel migrate
```

### 2. Thêm field vào model
`app/src/models/post.rs` (sửa)
```rust
#[model]
pub struct Post {
    pub id: i64,
    pub user_id: i64,
    pub title: String,
    pub body: String,
    #[default]
    pub word_count: i64,
    // ... các field còn lại giữ nguyên
}
```
- `#[default]` báo cho `create!` rằng cột này có giá trị mặc định trong DB, nên `create!(Post { ... })` không bắt buộc truyền `word_count`.

### 3. Viết job
`app/src/jobs/count_post_words.rs` (mới)
```rust
use laravel::model::update;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};

use crate::models::Post;

#[derive(Queueable)]
pub struct CountPostWords {
    pub post: Post,
}

#[job(tries = 3, backoff = 10.seconds())]
impl CountPostWords {
    async fn handle(self) -> laravel::Result<()> {
        let mut post = self.post;
        let count = post.body.split_whitespace().count() as i64;

        update!(post { word_count: count }).await?;

        Ok(())
    }
}
```

`app/src/jobs/mod.rs` (mới)
```rust
mod count_post_words;

pub use count_post_words::CountPostWords;
```

`app/src/lib.rs` (sửa): khai báo module để Laravel tìm thấy job
```rust
pub mod jobs;
```
- `handle(self)` nhận `self` (move), giống `post.delete()` ở bài 16: job chạy xong là hết.
- `tries = 3, backoff = 10.seconds()`: lỗi thì chờ 10 giây rồi thử lại, tối đa 3 lần, sau đó chuyển sang `failed_jobs`.

### 4. Dispatch job khi tạo và sửa bài
`app/src/http/handlers/posts.rs` (sửa)
```rust
use crate::jobs::CountPostWords;
```

Trong `store`, ngay sau dòng `let post = create!(Post { ... }).await?;` (giữ nguyên dòng đó, kể cả `cover_path` từ bài 27):
```rust
CountPostWords { post: post.clone() }.dispatch().await?;
```

Trong `update`, ngay sau dòng `update!(post { ... })`:
```rust
CountPostWords { post: post.clone() }.dispatch().await?;
```
- Cần `.clone()` vì job lấy quyền sở hữu `post`, trong khi `redirect!(show, &post)` phía sau vẫn cần dùng nó.
- `dispatch().await?` chỉ đẩy job vào bảng `jobs` rồi trả về ngay, request không phải chờ đếm từ.

### 5. Hiện số từ trên trang chi tiết
`app/resources/js/pages/Posts/Show.tsx` (sửa)
```tsx
interface Post {
    // ... các field cũ
    word_count: number;
}
```
Đặt chỗ hiện tác giả:
```tsx
<p className="text-sm text-[#706f6c]">
    by {post.user.name} · {post.word_count} từ
</p>
```

## Kiểm tra
```bash
# Xem worker xử lý job (dòng có prefix [queue])
docker compose logs -f app | grep queue
```
- Tạo một bài mới. Trong log sẽ có dòng `◆ …CountPostWords  12.3ms` (`◆` là thành công, `▲` là đang retry).
- Reload trang chi tiết thì thấy số từ. Nếu vẫn là 0, đợi vài giây vì worker chỉ hỏi DB 3 giây một lần (`--sleep=3`).

Xem job nằm trong bảng trước khi chạy:
```bash
docker compose exec app laravel queue:pause default
# tạo một bài trên trình duyệt, rồi:
docker compose exec postgres psql -U postgres -d laravel -c 'select id, queue, attempts from jobs'
docker compose exec app laravel queue:continue default
```
- Khi đang pause, job nằm trong bảng `jobs` và số từ vẫn là 0. Sau `queue:continue` thì worker chạy job, bảng trống lại.

Thử job bị fail: tạm thêm dòng này vào đầu `handle`, rồi tạo một bài:
```rust
Post::find_or_fail(0).await?;
```
```bash
docker compose exec app laravel queue:failed      # sau khoảng 20 giây (3 lần thử, mỗi lần cách 10 giây)
docker compose exec app laravel queue:retry all   # đẩy lại sau khi đã xoá dòng lỗi
```

## Lưu ý
- **Một cách khác: queued listener.** Thay vì dispatch job trong handler, có thể cho listener của bài 28 chạy nền: thêm `Queueable` vào derive của event (`#[derive(Event, Queueable)]`) và đổi thành `#[listener(queued)]`. Nên dùng job khi việc cần làm gắn với một model cụ thể. Nên dùng queued listener khi có nhiều việc cùng phản ứng với một sự kiện.
- **Đổi tên hoặc chuyển chỗ struct job:** job đang nằm trong queue sẽ không tìm thấy kiểu nữa. Nếu sợ điều này, đặt `#[job(name = "posts.count_words")]` cho tên cố định.
- **Thêm field mới vào job:** job cũ trong queue không có field đó. Đánh dấu `#[serde(default)]` để chúng vẫn deserialize được.
- **Muốn chạy ngay, không qua queue** (khi debug): đặt `QUEUE_CONNECTION=sync` trong `app/.env`, hoặc gọi `.dispatch_sync().await?`. Test cũng dùng `sync` mặc định.
- `update!` trong job cũng cập nhật `updated_at`, nên "ngày sửa" của bài sẽ đổi theo.
