# Bài 32: Task scheduling

**Docs:** [scheduling.md — Defining schedules](../../../docs/scheduling.md#defining-schedules), [Scheduling commands and programs](../../../docs/scheduling.md#scheduling-commands-and-programs), [Scheduling queued jobs](../../../docs/scheduling.md#scheduling-queued-jobs), [Running the scheduler](../../../docs/scheduling.md#running-the-scheduler), [Running the scheduler locally](../../../docs/scheduling.md#running-the-scheduler-locally), [Frequencies and constraints](../../../docs/scheduling.md#frequencies-and-constraints), [Preventing overlap](../../../docs/scheduling.md#preventing-overlap), [Task output](../../../docs/scheduling.md#task-output), [queues.md — Failed jobs](../../../docs/queues.md#failed-jobs)

## Mục tiêu
- Lệnh `posts:stats` (bài 31) tự chạy mỗi phút, kết quả ghi vào `storage/logs/posts-stats.log`.
- Một hàm async tự ghi log số bài mỗi 5 phút, và bảng `failed_jobs` (bài 29) được dọn mỗi ngày.
- Biết chạy scheduler khi dev và biết cách chạy nó trên production.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `routes/console.php` / `Kernel::schedule()` | hàm có `#[schedule::tasks]` trong `src/console/mod.rs` |
| `Schedule::command('posts:stats')->everyMinute()` | `schedule.command("posts:stats").every_minute()` |
| `Schedule::call(fn () => ...)` | `schedule.call(async_fn)` |
| `Schedule::job(new Job)` | `schedule.job(Job { ... })` |
| `->withoutOverlapping()` | `.without_overlapping()` |
| `->appendOutputTo(...)` | `.append_output_to(...)` |
| `php artisan schedule:work` / `schedule:list` | `laravel schedule:work` / `laravel schedule:list` |
| cron `* * * * * php artisan schedule:run` | cron `* * * * * ./app schedule:run` |

- **Lịch nằm trong code và được commit cùng app.** Server chỉ cần một dòng cron gọi `schedule:run` mỗi phút. Lệnh này xem task nào đến hạn trong phút đó rồi chạy.
- **Ba loại task:**
  - `command`: chạy một command của app trong process mới.
  - `call`: chạy một hàm async ngay trong process `schedule:run`.
  - `job`: đẩy một job vào queue cho worker chạy. Việc gì chạy lâu hơn vài giây thì dùng `job`, vì deploy hoặc crash có thể cắt ngang `call`.
- **Mọi giờ đều tính theo UTC.** `daily_at("08:00")` là 15:00 giờ Việt Nam.
- **`laravel dev` không chạy scheduler**, nó chỉ chạy server, queue và Vite. Khi dev, phải tự mở `schedule:work`.
- **Các task đến hạn chạy song song.** Task lỗi được báo qua error handler, các task khác vẫn chạy tiếp. Phút nào bị lỡ (máy tắt) thì bỏ qua, không chạy bù.

## Các bước

### 1. Khai báo lịch
`app/src/console/mod.rs` (sửa). File này đã có sẵn lịch cho `inspire`.
```rust
mod inspire;
mod posts_stats;

use laravel::schedule::{self, Schedule};

use crate::models::Post;

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.command("inspire").hourly();

    schedule
        .command("posts:stats --latest 3")
        .every_minute()
        .without_overlapping()
        .append_output_to("storage/logs/posts-stats.log");

    schedule.call(log_post_count).name("log-post-count").every_five_minutes();

    schedule.command("queue:flush --hours=48").daily();
}

async fn log_post_count() -> laravel::Result<()> {
    let posts = Post::query().count().await?;

    tracing::info!(posts, "Post count");

    Ok(())
}
```
- `command(...)` viết như gõ trên terminal. Tham số tính lúc chạy thì truyền bằng `.args([...])` để không phải lo escape.
- `without_overlapping()` bỏ qua lần chạy mới nếu lần trước chưa xong. Nó dùng lock trong cache, và app đang dùng `CACHE_STORE=database` nên lock được chia sẻ giữa các process.
- `name(...)` không bắt buộc với `call` thường, nhưng bắt buộc khi `call` dùng `without_overlapping` hoặc `on_one_runner`, vì scheduler cần một khoá ổn định.
- Output của command mặc định bị bỏ đi. `append_output_to` ghi nối vào file, thư mục `storage/logs` có sẵn.
- `queue:flush --hours=48` xoá các job fail cũ hơn 48 giờ, theo gợi ý trong queues.md.

### 2. (Tuỳ chọn) Lên lịch một job
Nếu muốn task chạy trong queue worker, dùng `job`. Ví dụ với một job không cần tham số:
```rust
schedule.job(SendWeeklyDigest).weekly_on(Weekday::Monday, "01:00");
```
- Import `use laravel::schedule::Weekday;`. Job `CountPostWords` của bài 29 cần một `post` cụ thể nên không hợp để chạy định kỳ.

## Kiểm tra
```bash
docker compose exec app laravel schedule:list      # mỗi task, cron expression, lần chạy tới (UTC)
docker compose exec app laravel schedule:run       # chạy một lần các task đến hạn trong phút này
```
- `schedule:list` có 4 dòng: `inspire` (hourly), `posts:stats` (`* * * * *`), `log-post-count` (`*/5 * * * *`), `queue:flush` (daily).

Chạy scheduler liên tục, trong một terminal riêng:
```bash
docker compose exec app laravel schedule:work
```
```bash
tail -f app/storage/logs/posts-stats.log           # mỗi phút có thêm một bảng
```
- Dòng log `Post count posts=…` hiện ngay trong terminal đang chạy `schedule:work`, 5 phút một lần. App dùng `LOG_CHANNEL=stderr`, và process chạy bằng `docker compose exec` ghi ra terminal đó chứ không vào `docker compose logs`.
- Dừng bằng Ctrl+C.

## Lưu ý
- **`schedule:work` chạy binary lúc nó khởi động.** Sửa lịch hoặc command thì phải dừng rồi chạy lại, nó không tự rebuild như `nodemon`.
- **Muốn scheduler chạy cùng `docker compose up`**, có thể thêm một service riêng dùng cùng image, với `command: laravel schedule:work`. Lần đầu nó sẽ build song song với service `app` trên cùng volume `cargo-build`, nên khởi động chậm hơn.
- **Trên production**, chỉ cần một trong hai cách:
  - Cron gọi binary đã build: `* * * * * cd /app && ./app schedule:run >> /dev/null 2>&1`.
  - Một process hoặc container chạy `./app schedule:work`.
  Bài 36 sẽ dùng một trong hai cách này.
- **Nhiều server cùng chạy scheduler** thì mỗi server đều chạy mọi task. Thêm `.on_one_runner()` để mỗi phút chỉ một server chạy task đó.
- Chỉ chạy ở môi trường nhất định: `.environments(["production"])`. Chỉ chạy trong khung giờ: `.between("08:00", "17:00")`, tính theo UTC.
- Lock bị kẹt sau crash thì chạy `laravel schedule:clear-cache`.
