# Tuỳ chọn: Workflows

**Docs:** [workflows.md — Introduction](../../../../docs/workflows.md#introduction), [workflows.md — The workflow tables](../../../../docs/workflows.md#the-workflow-tables), [workflows.md — Defining workflows](../../../../docs/workflows.md#defining-workflows), [workflows.md — Starting runs](../../../../docs/workflows.md#starting-runs), [workflows.md — Steps](../../../../docs/workflows.md#steps), [workflows.md — Rules for handle](../../../../docs/workflows.md#rules-for-handle), [workflows.md — Commands](../../../../docs/workflows.md#commands)

## Mục tiêu
- Khi có người đăng ký, chạy một quy trình nhiều bước: chờ 2 phút, đếm số bài của user, nếu chưa viết bài nào thì ghi log nhắc nhở.
- Xem trạng thái của từng run bằng `workflow:list` và `workflow:show`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| Chuỗi job `->delay()` + cột trạng thái tự quản lý | Một hàm `async fn handle` có `run.step` và `run.sleep` |
| Không có sẵn | `laravel workflow:list`, `workflow:show {id}`, `workflow:retry {id}` |

- Mỗi lần "advance" là một queued job. Worker chạy `handle` lại từ đầu và bỏ qua các step đã lưu kết quả.
- Mọi I/O (query DB, gọi HTTP) phải nằm trong `run.step(...)`. Await thứ khác ngoài `&Run` thì run fail.
- Tên step phải là duy nhất trong một run.
- Lúc `sleep`, không có worker nào phải chờ: Laravel lên lịch một delayed job.

## Các bước
### 1. Bảng lưu workflow
```bash
docker compose exec app laravel make:migration create_workflow_tables
```
`app/database/migrations/<timestamp>_create_workflow_tables.rs` (thay toàn bộ nội dung)
```rust
laravel::workflow::tables!();
```
```bash
docker compose exec app laravel migrate
```

### 2. Viết workflow
`app/src/workflows/remind_new_user.rs` (mới)
```rust
use laravel::queue::Queueable;
use laravel::time::ToSpan;
use laravel::workflow::{Run, workflow};

use crate::models::Post;

#[derive(Queueable)]
pub struct RemindNewUser {
    pub user_id: i64,
}

#[workflow(name = "users.remind_new_user")]
impl RemindNewUser {
    async fn handle(self, run: &Run) -> laravel::Result<()> {
        run.sleep(2.minutes()).await?;

        let posts = run.step("count posts", self.count_posts()).await?;

        if posts == 0 {
            run.step("log reminder", self.log_reminder()).await?;
        }

        Ok(())
    }
}

impl RemindNewUser {
    async fn count_posts(&self) -> laravel::Result<u64> {
        Post::query().filter(Post::user_id.eq(self.user_id)).count().await
    }

    async fn log_reminder(&self) -> laravel::Result<()> {
        tracing::info!(user_id = self.user_id, "New user has not written a post yet");

        Ok(())
    }
}
```
- Lưu `user_id` thay vì cả model `User`, vì dữ liệu có thể đổi trong lúc run đang ngủ.
- `name = "users.remind_new_user"` cố định tên run. Sau này đổi tên struct hay chuyển file thì các run đang chạy vẫn tìm được code.
- Helper để ở một `impl` riêng cho rõ ràng: `#[workflow]` chỉ cần `handle`.

`app/src/workflows/mod.rs` (mới)
```rust
mod remind_new_user;

pub use remind_new_user::RemindNewUser;
```

`app/src/lib.rs` (sửa)
```rust
pub mod workflows;
```

### 3. Bắt đầu run khi đăng ký
`app/src/http/handlers/registrations.rs` (sửa, trong `store`, sau khi tạo user)
```rust
use crate::workflows::RemindNewUser;

RemindNewUser { user_id: user.id }.start().await?;
```

## Kiểm tra
```bash
docker compose exec app laravel workflow:list
docker compose exec app laravel workflow:show <id>
docker compose logs -f app | grep "has not written"
```
- Đăng ký một tài khoản mới ở `/register`. `workflow:list` hiện run mới đang ngủ.
- Sau 2 phút, nếu tài khoản đó chưa viết bài nào thì log hiện dòng nhắc nhở và `workflow:show` hiện đủ 3 bước (`sleep 1`, `count posts`, `log reminder`).
- Đăng ký thêm một tài khoản và viết bài trong vòng 2 phút: run kết thúc mà không có bước `log reminder`.

## Lưu ý
- Workflow cần queue connection hỗ trợ delay. App đang dùng `QUEUE_CONNECTION=database`, đáp ứng được.
- Đổi tên step có side effect khi đang có run dở dang thì step đó sẽ chạy lại. Xem [bảng thay đổi an toàn](../../../../docs/workflows.md#changing-a-workflow-with-runs-in-flight).
- Production nên lên lịch `workflow:recover` và `workflow:prune` (bài 32) để cứu các run bị kẹt và dọn bảng.
