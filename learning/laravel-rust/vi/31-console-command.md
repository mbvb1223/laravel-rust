# Bài 31: Console command

**Docs:** [console.md — Writing commands](../../../docs/console.md#writing-commands), [Arguments and options](../../../docs/console.md#arguments-and-options), [Exit status](../../../docs/console.md#exit-status), [Registering commands](../../../docs/console.md#registering-commands), [Writing output](../../../docs/console.md#writing-output), [models.md — Aggregates](../../../docs/models.md#aggregates), [model-relationships.md — Counting related rows](../../../docs/model-relationships.md#counting-related-rows)

## Mục tiêu
- Có lệnh `laravel posts:stats` in ra số user, số bài, số comment, kèm bảng các bài mới nhất.
- Biết khai báo tham số và option cho command, và trả exit code khác 0.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `php artisan make:command PostsStats` | tự viết một hàm `async` trong `src/console/` |
| `protected $signature = 'posts:stats {--latest=5}'` | tham số hàm + `#[arg(long, default_value_t = 5)]` (dùng clap) |
| `protected $description = '...'` | doc comment `///` trên hàm |
| `$this->info()`, `$this->table()` | `console.info()`, `console.table()` |
| `return Command::FAILURE;` | trả `Ok(1)` với kiểu `laravel::Result<u8>` |
| Đăng ký trong `routes/console.php` hoặc tự discover | tự discover, chỉ cần khai báo `mod` |
| `php artisan posts:stats` | `laravel posts:stats` (hoặc `cargo run -- posts:stats`) |

- **Command nằm trong chính binary của app.** Chạy binary không có tham số thì nó là web server, có tên command thì nó chạy command đó. `laravel <cmd>` chỉ compile rồi gọi binary.
- **Kiểu của tham số quyết định cách parse:** `u64`/`String` là bắt buộc, `Option<T>` là tuỳ chọn, `bool` + `#[arg(long)]` là cờ `--flag`, `Vec<T>` là lặp nhiều lần.
- **Tham số inject không tính là input CLI:** `console: &mut Console`, `Inject<T>`, `Section<T>` được framework truyền vào. Clap bỏ qua chúng khi parse.
- **Status và kết quả ra hai luồng khác nhau:** `info/warn/error/success` ghi ra stderr, còn `line/table` ghi ra stdout. Nhờ vậy `laravel posts:stats > out.txt` chỉ lấy phần bảng.
- Command có đủ `config()`, model và log như handler, nhưng không có request và session.

## Các bước

### 1. Viết command
`app/src/console/posts_stats.rs` (mới)
```rust
use laravel::console::{Console, command};

use crate::models::{Comment, Post, User};

/// Show how many users, posts, and comments the app has.
#[command("posts:stats")]
pub async fn posts_stats(
    /// How many of the newest posts to list.
    #[arg(long, default_value_t = 5)]
    latest: u64,
    /// Exit with status 1 when there are no posts.
    #[arg(long)]
    fail_if_empty: bool,
    console: &mut Console,
) -> laravel::Result<u8> {
    let users = User::query().count().await?;
    let posts = Post::query().count().await?;
    let comments = Comment::query().count().await?;

    if posts == 0 && fail_if_empty {
        console.error("There are no posts.");

        return Ok(1);
    }

    console.info(format!("{users} users, {posts} posts, {comments} comments"));

    let newest = Post::query()
        .with(Post::user)
        .with_count(Post::comments)
        .latest(Post::created_at)
        .limit(latest)
        .get()
        .await?;

    console.table(
        ["ID", "Title", "Author", "Comments"],
        newest.iter().map(|post| {
            [
                post.id.to_string(),
                post.title.clone(),
                post.user.name.clone(),
                post.comments.count().to_string(),
            ]
        }),
    );

    Ok(0)
}
```
- `with_count(Post::comments)` chỉ đếm, không load comment. Đọc số đếm bằng `post.comments.count()`.
- `limit` nhận `u64`, nên `latest` khai báo kiểu `u64`.
- Clap đổi `fail_if_empty` thành cờ `--fail-if-empty`.

### 2. Khai báo module
`app/src/console/mod.rs` (sửa)
```rust
mod inspire;
mod posts_stats;
```
- Chỉ cần `mod`, không cần đăng ký ở đâu khác. Command viết bằng struct (`#[derive(clap::Parser)]`) thì khác: phải đăng ký bằng `with_commands` trong `src/app.rs`.

## Kiểm tra
```bash
docker compose exec app laravel list                  # có nhóm "posts" với posts:stats
docker compose exec app laravel posts:stats --help    # mô tả lấy từ doc comment
docker compose exec app laravel posts:stats
docker compose exec app laravel posts:stats --latest 2
docker compose exec app laravel posts:stats --fail-if-empty; echo "exit=$?"
```
- Dòng đầu là tổng số user, bài, comment. Sau đó là bảng `ID | Title | Author | Comments`.
- `--latest 2` chỉ in 2 bài mới nhất.
- `exit=0` khi DB có bài. Muốn thấy `exit=1` thì chạy trên DB không có bài nào.

## Lưu ý
- Gõ sai kiểu, ví dụ `--latest abc`, thì clap báo lỗi trước khi command chạy, giống validation của form.
- Muốn hỏi người dùng (`console.ask`, `console.confirm`, `console.password`) hay hiện progress bar (`console.progress`), xem [Prompting for input](../../../docs/console.md#prompting-for-input) và [Showing progress](../../../docs/console.md#showing-progress). Ví dụ `posts:prune` trong docs xoá nhiều bản ghi kèm progress bar.
- Khi chạy tự động (cron, CI) mà không có ai trả lời prompt, thêm `-n` (`--no-interaction`) để dùng giá trị mặc định.
- Bài 32 sẽ dùng chính command này để chạy định kỳ.
