# Bài 35: Service container và context

**Docs:** [container.md — Introduction](../../../docs/container.md#introduction), [container.md — Registering services with attributes](../../../docs/container.md#service-functions), [container.md — Using services](../../../docs/container.md#using-services), [container.md — Singletons and shared state](../../../docs/container.md#services-are-shared), [configuration.md — Your own configuration sections](../../../docs/configuration.md#your-own-config-sections), [context.md — Adding to the context](../../../docs/context.md#adding-to-the-context), [context.md — Memoizing with once](../../../docs/context.md#memoizing-with-once), [logging.md — Adding context](../../../docs/logging.md#adding-context), [middleware.md — Middleware arguments](../../../docs/middleware.md#middleware-arguments)

## Mục tiêu
- Trang chi tiết bài hiện "~N phút đọc". Con số được tính bởi service `ReadingTime`, lấy từ container. Số từ đọc mỗi phút đặt trong `.env`.
- Mỗi dòng log trong một request của user đã đăng nhập tự có thêm `user_id="..."`, không phải truyền tay.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `$this->app->singleton(ReadingTime::class, fn () => ...)` trong ServiceProvider | `#[singleton] async fn reading_time(...) -> laravel::Result<ReadingTime>` đặt cạnh code của service |
| `$this->app->bind(...)` | `#[bind]` (tạo mới mỗi lần có chỗ cần) |
| type-hint `ReadingTime $reading` trong controller | tham số `reading: Inject<ReadingTime>` |
| `app(ReadingTime::class)` | `laravel::resolve::<ReadingTime>().await?` |
| `config('services.reading.wpm')` | struct `#[derive(Section)]` + tham số `Section<ReadingConfig>` |
| `Context::add('user_id', ...)` (Laravel 11+) | `laravel::context::add("user_id", ...)` |
| `once(fn () => ...)` | `#[laravel::once]` |

- **Khi nào nên dùng container:** cho kiểu giữ cấu hình, client gọi ra ngoài, state dùng chung, hoặc thứ cần thay bằng bản giả khi test. Logic không có state thì cứ viết `pub async fn` thường, như module `stats` ở bài 33. Docs nói rõ điều này.
- **Singleton dùng chung giữa mọi request:** field của service chỉ chứa thứ request nào cũng dùng (cấu hình, client). Thông tin riêng của từng request (user hiện tại, …) thì truyền qua tham số của method.
- **Service được build lần đầu khi có chỗ cần tới**, không phải lúc app khởi động. Nếu factory lỗi, request đầu tiên cần service đó sẽ nhận lỗi.
- **Context:** mỗi request, command hay job có context riêng. Giá trị bạn `context::add` vào sẽ tự gắn vào mọi dòng log sau đó, đi theo job được dispatch, và bị xoá khi request kết thúc.
- **Ba cách "nhớ" giá trị:** `#[laravel::once]` nhớ trong một request. Cache (bài 33) nhớ qua nhiều request. Singleton nhớ suốt đời process.

## Các bước

### 1. Service `ReadingTime` và config section của nó
`app/src/services/reading_time.rs` (mới)
```rust
use laravel::config::Section;
use laravel::container::singleton;

#[derive(Clone, Section)]
pub struct ReadingConfig {
    #[env("READING_WORDS_PER_MINUTE", default = 200)]
    pub words_per_minute: u32,
}

pub struct ReadingTime {
    words_per_minute: u32,
}

impl ReadingTime {
    pub fn minutes(&self, text: &str) -> u32 {
        let words = text.split_whitespace().count() as u32;

        words.div_ceil(self.words_per_minute).max(1)
    }
}

#[singleton]
async fn reading_time(config: Section<ReadingConfig>) -> laravel::Result<ReadingTime> {
    Ok(ReadingTime {
        words_per_minute: config.words_per_minute,
    })
}
```
`app/src/services/mod.rs` (mới)
```rust
pub mod reading_time;
```
`app/src/lib.rs` (sửa): thêm
```rust
pub mod services;
```
- `#[singleton]` biến hàm `reading_time` thành factory của service. Laravel tự tìm thấy nó, không cần đăng ký trong `app.rs`. Điều kiện là module chứa nó phải được khai báo, ở đây là `pub mod services;`. Rust chỉ compile những module được khai báo.
- Config section không cần đăng ký: Laravel đọc nó từ env lúc app khởi động. Thiếu biến `READING_WORDS_PER_MINUTE` thì dùng `default = 200`.

### 2. Dùng service trong handler `show`
`app/src/http/handlers/posts.rs` (sửa): thêm tham số `Inject<ReadingTime>` vào `show` (bài 18, đã sửa ở bài 24)
```rust
use crate::services::reading_time::ReadingTime;

pub async fn show(reading_time: Inject<ReadingTime>, mut post: Post) -> laravel::Result<Page> {
    // ... load user + comments như bài 24 ...
    let reading_minutes = reading_time.minutes(&post.body);

    Ok(inertia::render("Posts/Show", props! { post, readingMinutes => reading_minutes }))
}
```
- `Inject<T>` deref ra `&T`, nên gọi thẳng được `reading_time.minutes(...)`.
- Nếu `props!` của `show` đang có thêm prop khác (ví dụ `can`), giữ nguyên và chỉ thêm `readingMinutes`.
- Ở chỗ không có tham số handler, như job, command hay scheduled task, dùng `let reading_time = laravel::resolve::<ReadingTime>().await?;`.

`app/resources/js/pages/Posts/Show.tsx` (sửa)
```tsx
interface Props {
    // ... các prop đã có ...
    readingMinutes: number;
}

// dưới dòng tác giả:
<p className="text-sm text-[#706f6c]">~{readingMinutes} phút đọc</p>
```

### 3. Đổi cấu hình qua `.env`
`app/.env` (sửa): thêm
```ini
READING_WORDS_PER_MINUTE=50
```
- `nodemon` theo dõi cả `.env`, nên server tự restart. Reload trang chi tiết sẽ thấy số phút tăng.

### 4. Gắn `user_id` vào context cho log
`app/src/http/middleware/mod.rs` (sửa): thêm middleware
```rust
use laravel::auth::Auth;

use crate::models::User;

#[middleware]
pub async fn add_user_to_context(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if let Some(user) = auth.user().await? {
        laravel::context::add("user_id", user.id.to_string());
    }

    Ok(next.run(request).await)
}
```
`app/src/app.rs` (sửa): thêm vào nhóm `web`, sau middleware của Inertia
```rust
use crate::http::middleware::{HandleInertiaRequests, add_user_to_context, example_middleware};

middleware.web(|web| {
    web.append(inertia::middleware(HandleInertiaRequests))
        .append(example_middleware)
        .append(add_user_to_context);
});
```
- Middleware này cần session để biết ai đang đăng nhập. Global middleware chạy trước khi session bắt đầu, nên phải gắn vào nhóm `web` chứ không gắn global.
- Laravel cache user đã resolve trong suốt request, nên `auth.user()` ở đây không tốn thêm query khi handler gọi lại.

### 5. Viết một dòng log để thấy context
Trong `posts::show`, trước `Ok(...)`:
```rust
tracing::info!(post.id = post.id, "Post viewed");
```

## Kiểm tra
```bash
docker compose logs -f app | grep "Post viewed"
```
- Mở một bài khi **chưa** đăng nhập: dòng log không có `user_id`.
- Đăng nhập rồi mở lại: dòng log kết thúc bằng `user_id="2"`, dù handler không hề truyền user vào `tracing::info!`.
- Trang chi tiết hiện "~N phút đọc". Đổi `READING_WORDS_PER_MINUTE` thì con số đổi theo.

## Lưu ý
- Đăng ký service vào container, đừng đăng ký `Arc<ReadingTime>`. Container đã tự chia sẻ một instance. Chỉ dùng `Arc<T>` cho field của một service phụ thuộc vào service khác.
- Service cần thay đổi state (ví dụ đếm số lượt) thì dùng `AtomicU64` hoặc `Mutex`, vì method chỉ có `&self`. Không giữ `std::sync::Mutex` qua một `.await`, nếu không handler sẽ không compile.
- `tokio::spawn` không mang context theo. Phải dùng `laravel::task::spawn` thì log và các helper bên trong task mới còn hoạt động.
- Ví dụ trong docs đều đưa vào `context::add` giá trị kiểu string, nên ở đây dùng `user.id.to_string()`. Docs chưa nói rõ có nhận số trực tiếp hay không.
