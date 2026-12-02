# Bài 33: Cache và rate limiting

**Docs:** [cache.md — Retrieve and store](../../../docs/cache.md#retrieve-and-store), [cache.md — Removing items](../../../docs/cache.md#removing-items), [cache.md — Configuration](../../../docs/cache.md#configuration), [rate-limiting.md — Throttling routes](../../../docs/rate-limiting.md#throttling-routes), [rate-limiting.md — Responses](../../../docs/rate-limiting.md#responses), [context.md — Memoizing with once](../../../docs/context.md#memoizing-with-once)

## Mục tiêu
- Trang `/posts` hiện "N bài · M bình luận". Hai con số này được cache 10 phút, không phải đếm lại ở mỗi request.
- Tạo bài, xoá bài hoặc bình luận thì cache bị xoá, nên con số luôn đúng.
- Mỗi user chỉ gửi được tối đa 5 bình luận mỗi phút. Gửi quá thì nhận `429 Too Many Requests`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `Cache::remember('stats', 600, fn () => ...)` | `cache::remember("stats", 10.minutes(), async \|\| ...).await?` |
| `Cache::forget('stats')` | `cache::forget("stats").await?` |
| `->middleware('throttle:5,1')` | `.middleware(Throttle::per_minute(5))` |
| `RateLimiter::for('comments', ...)` | `Throttle::per_minute(5).bucket("comments")` |
| `php artisan cache:clear` | `laravel cache:clear` |

- **Store mặc định:** `.env` đang để `CACHE_STORE=database`, nên giá trị cache nằm trong bảng `cache` (tạo từ migration `create_cache_table` của app). Nếu không đặt `CACHE_STORE`, Laravel dùng `memory`: cache riêng cho từng process và mất khi restart.
- **Giá trị được lưu dưới dạng JSON:** kiểu nào implement `Serialize` + `Deserialize` thì cache được. Khi bạn đổi struct, `remember` coi giá trị cũ không đọc được là cache miss và tính lại, không báo lỗi.
- **Closure của `remember` trả về `laravel::Result`:** dùng `?` bên trong được. Nếu closure lỗi thì không có gì bị cache.
- **Rate limit cũng dùng cache:** bộ đếm của `Throttle` nằm trong cache store mặc định. User đã đăng nhập được đếm theo user id, guest được đếm theo IP.
- **Ba cách "nhớ" giá trị:** cache (bài này) giữ qua nhiều request. `#[laravel::once]` chỉ giữ trong một request ([context.md](../../../docs/context.md#memoizing-with-once)). Singleton giữ suốt đời process (bài 35).

## Các bước

### 1. Module `stats` đọc và xoá cache
`app/src/stats.rs` (mới)
```rust
use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::models::{Comment, Post};

const KEY: &str = "stats";

#[derive(Serialize, Deserialize)]
pub struct Stats {
    pub posts: u64,
    pub comments: u64,
}

pub async fn get() -> laravel::Result<Stats> {
    cache::remember(KEY, 10.minutes(), async || {
        Ok(Stats {
            posts: Post::query().count().await?,
            comments: Comment::query().count().await?,
        })
    })
    .await
}

pub async fn forget() -> laravel::Result<()> {
    cache::forget(KEY).await?;

    Ok(())
}
```
- Đây là logic không có state, nên chỉ cần vài hàm `pub async fn` trong một module, không cần service hay struct đăng ký vào container (container.md khuyên đúng như vậy).

`app/src/lib.rs` (sửa): thêm một dòng
```rust
pub mod stats;
```

### 2. Gửi `stats` sang trang Index
`app/src/http/handlers/posts.rs` (sửa): giữ nguyên phần query, tìm kiếm và phân trang từ bài 19–20, chỉ thêm `stats`:
```rust
use crate::stats;

pub async fn index(/* các tham số từ bài 19–20 giữ nguyên */) -> laravel::Result<Page> {
    // ... query + paginate như cũ ...
    let stats = stats::get().await?;

    Ok(inertia::render("Posts/Index", props! { posts, filters, stats }))
}
```
- Thêm `stats` vào `props!` đang có. Các prop còn lại giữ nguyên tên như ở bài 19–20.

### 3. Xoá cache khi dữ liệu thay đổi
Trong 3 handler ghi dữ liệu, gọi `stats::forget()` ngay sau khi ghi xong vào DB:

`app/src/http/handlers/posts.rs` (sửa)
```rust
pub async fn store(/* ... */) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;
    stats::forget().await?;
    // ... redirect như cũ ...
}

pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;
    post.delete().await?;
    stats::forget().await?;
    // ... redirect như cũ ...
}
```

`app/src/http/handlers/post_comments.rs` (sửa): trong `store`, sau `create!(Comment { ... })`:
```rust
stats::forget().await?;
```
- Xoá bài sẽ xoá luôn các comment của nó (`cascade_on_delete`), nên `destroy` cũng phải xoá cache.
- Có cách khác: xoá cache trong listener của `CommentCreated` (bài 28). Khi đó handler không cần biết đến cache.

### 4. Hiện số liệu trên trang
`app/resources/js/pages/Posts/Index.tsx` (sửa)
```tsx
interface Props {
    // ... các prop đã có ...
    stats: { posts: number; comments: number };
}

// trong JSX, ngay dưới <h1>Posts</h1>:
<p className="text-sm text-[#706f6c]">
    {stats.posts} bài · {stats.comments} bình luận
</p>
```
- Nhớ lấy `stats` ra trong tham số của component: `export default function Index({ posts, stats, ... }: Props)`.

### 5. Giới hạn số bình luận
`app/src/routes/web.rs` (sửa): trong nhóm `Authenticate`, gắn thêm `Throttle` vào route bình luận của bài 24
```rust
use laravel::http::middleware::Throttle;

route.middleware(Authenticate).group(|route| {
    // ... các route khác giữ nguyên ...
    route
        .post("/posts/{post}/comments", post_comments::store)
        .middleware(Throttle::per_minute(5).bucket("comments"));
});
```
- `bucket("comments")` cho route này một bộ đếm riêng. Không có bucket thì mọi route cùng dùng `per_minute(5)` sẽ chung một bộ đếm.
- Route nằm trong nhóm `Authenticate`, nên `Throttle` đếm theo user id chứ không theo IP.

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select key, expiration from cache'
docker compose exec app laravel cache:clear
```
- Mở `/posts`: thấy dòng "N bài · M bình luận". Bảng `cache` có một key kết thúc bằng `stats` (đứng trước là `CACHE_PREFIX`, mặc định suy ra từ tên app).
- Tạo một bài rồi quay lại `/posts`: số bài tăng ngay, không phải chờ 10 phút.
- Vào trang chi tiết một bài, gửi 6 bình luận liên tục trong vòng một phút. Lần thứ 6 hiện trang lỗi `429`, là trang `Error.tsx` qua `error_page` của Inertia middleware.
- Trong DevTools → Network, response của route bình luận có header `X-RateLimit-Limit: 5` và `X-RateLimit-Remaining`.

## Lưu ý
- Throttle dùng token bucket: hết lượt thì cứ khoảng 12 giây (60/5) có lại 1 lượt, không phải chờ hết nguyên một phút.
- Login (bài 14) dùng `rate_limit::check/hit/clear` viết tay để chỉ đếm lần đăng nhập sai. `Throttle` thì đếm mọi request vào route.
- `cache:clear` không xoá được store `memory` của server đang chạy. Store `database` (đang dùng) thì xoá được.
- `cache::flush()` / `cache:clear` xoá **toàn bộ** bảng `cache`, kể cả bộ đếm rate limit.
