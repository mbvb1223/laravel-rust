# Tuỳ chọn: Broadcasting và WebSockets

**Docs:** [broadcasting.md — Configuration](../../../../docs/broadcasting.md#configuration), [broadcasting.md — Broadcasting events](../../../../docs/broadcasting.md#broadcasting-events), [broadcasting.md — Installing Echo](../../../../docs/broadcasting.md#installing-echo), [broadcasting.md — Public and presence channels](../../../../docs/broadcasting.md#public-and-presence-channels), [websockets.md — Running the server](../../../../docs/websockets.md#running-the-server)

## Mục tiêu
- Mở trang chi tiết một bài ở hai tab. Comment ở tab A thì tab B tự hiện comment mới, không cần F5.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `implements ShouldBroadcast` + `broadcastOn()` | `#[event(broadcast(public = "posts.{post_id}"))]` |
| `php artisan reverb:start` | `laravel reverb:start` (cần Cargo feature `reverb`) |
| `Echo.channel(...).listen(...)` | `useEchoPublic(channel, event, callback)` |

- Broadcast đi qua queue, nên cần queue worker chạy (`laravel dev` đã chạy sẵn worker).
- Payload gửi xuống trình duyệt là các field `pub` của event. Field private hoặc `pub(crate)` không được gửi.
- Kênh public thì ai cũng subscribe được. Chỉ gửi dữ liệu mà ai cũng được xem, ở đây chỉ gửi `post_id`.
- Echo mặc định thêm prefix `App.Events` vào tên event, nên cấu hình `namespace: false`.

## Các bước
### 1. Bật Reverb
`app/Cargo.toml` (sửa)
```toml
laravel-rust = { version = "0.1", features = ["database-postgres", "redis", "sqs", "reverb"] }
```

`app/.env` (sửa)
```ini
BROADCAST_CONNECTION=reverb
REVERB_APP_ID=laravel-rust
REVERB_APP_KEY=local-key
REVERB_APP_SECRET=local-secret
REVERB_HOST=localhost
REVERB_PORT=8080
REVERB_SCHEME=http
```
- Các dòng `VITE_REVERB_*` có sẵn trong `.env`, giữ nguyên.

### 2. Mở port 8080 cho container
`docker-compose.yml` (sửa)
```yaml
    ports:
      - "8686:8000"
      - "5173:5173"
      - "8080:8080"
```
```bash
docker compose up -d app
```
- Reverb chạy trong container `app`, nên `REVERB_HOST=localhost` đúng cho cả app (cùng container) lẫn trình duyệt (qua port đã map).

### 3. Cho `CommentCreated` broadcast
`app/src/events/mod.rs` (sửa): thêm attribute `broadcast` vào event của bài 28
```rust
#[derive(Event)]
#[event(broadcast(public = "posts.{post_id}"))]
pub struct CommentCreated {
    pub comment_id: i64,
    pub post_id: i64,
    pub user_id: i64,
}
```
- Không cần dispatch thêm: `post_comments::store` đã dispatch `CommentCreated` từ bài 28. Listener ghi log vẫn chạy như cũ, ngoài ra event còn được đẩy tới kênh `posts.{post_id}` ([broadcasting.md](../../../../docs/broadcasting.md#broadcasting-events)).
- Kênh `public` thì ai cũng nghe được, nên payload (`comment_id`, `post_id`, `user_id`) phải là dữ liệu công khai được.

### 4. Cài Echo và cấu hình
```bash
docker compose exec app npm install @laravel/echo-react laravel-echo pusher-js
```

`app/resources/js/app.tsx` (sửa, thêm ở đầu file)
```tsx
import { configureEcho } from '@laravel/echo-react';

configureEcho({
    broadcaster: 'reverb',
    namespace: false,
});
```

### 5. Lắng nghe trên trang chi tiết
`app/resources/js/pages/Posts/Show.tsx` (sửa)
```tsx
import { router } from '@inertiajs/react';
import { useEchoPublic } from '@laravel/echo-react';

// trong component, sau khi có `post`:
useEchoPublic(`posts.${post.id}`, 'CommentCreated', () => {
    router.reload();
});
```
- `router.reload()` gọi lại handler `show` để lấy danh sách comment mới. Đây cũng là cách `app.tsx` đang dùng khi server restart.

## Kiểm tra
```bash
docker compose exec app laravel reverb:start --debug
```
- Mở terminal thứ hai để chạy lệnh trên và để nó chạy.
- Mở `http://localhost:8686/posts/1` ở hai tab. Comment ở tab A, sau khoảng 1 giây tab B tự hiện comment mới.
- Terminal Reverb (`--debug`) in ra tin nhắn trên kênh `posts.1`.

## Lưu ý
- Inertia có [live props](../../../../docs/inertia.md#live-props) (`.live(inertia::on(&event)?)`), tự reload prop mà không cần `useEchoPublic`. Tính năng này cần `@inertiajs/react` từ 3.11, còn app đang cài 3.8.0.
- Không thấy gì thì kiểm tra lần lượt: queue worker có chạy không (`docker compose logs app | grep queue`), `BROADCAST_CONNECTION` đã là `reverb` chưa, port 8080 đã map chưa.
- Kênh private (`private = "..."`) cần thêm callback phân quyền trong `src/routes/channels.rs` ([Authorizing subscriptions](../../../../docs/broadcasting.md#authorizing-subscriptions)).
