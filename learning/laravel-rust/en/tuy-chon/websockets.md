# Optional: Broadcasting and WebSockets

**Docs:** [broadcasting.md — Configuration](../../../../docs/broadcasting.md#configuration), [broadcasting.md — Broadcasting events](../../../../docs/broadcasting.md#broadcasting-events), [broadcasting.md — Installing Echo](../../../../docs/broadcasting.md#installing-echo), [broadcasting.md — Public and presence channels](../../../../docs/broadcasting.md#public-and-presence-channels), [websockets.md — Running the server](../../../../docs/websockets.md#running-the-server)

## Goal
- Open a post's detail page in two tabs. Comment in tab A and tab B shows the new comment on its own, without F5.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `implements ShouldBroadcast` + `broadcastOn()` | `#[event(broadcast(public = "posts.{post_id}"))]` |
| `php artisan reverb:start` | `laravel reverb:start` (needs the `reverb` Cargo feature) |
| `Echo.channel(...).listen(...)` | `useEchoPublic(channel, event, callback)` |

- Broadcasts go through the queue, so a queue worker must be running (`laravel dev` already runs one).
- The payload sent to the browser is the event's `pub` fields. Private or `pub(crate)` fields aren't sent.
- Anyone can subscribe to a public channel. Only send data everyone may see; here that's just `post_id`.
- Echo prefixes event names with `App.Events` by default, so set `namespace: false`.

## Steps
### 1. Enable Reverb
`app/Cargo.toml` (edit)
```toml
laravel-rust = { version = "0.1", features = ["database-postgres", "redis", "sqs", "reverb"] }
```

`app/.env` (edit)
```ini
BROADCAST_CONNECTION=reverb
REVERB_APP_ID=laravel-rust
REVERB_APP_KEY=local-key
REVERB_APP_SECRET=local-secret
REVERB_HOST=localhost
REVERB_PORT=8080
REVERB_SCHEME=http
```
- The `VITE_REVERB_*` lines already exist in `.env`; leave them as they are.

### 2. Expose port 8080 on the container
`docker-compose.yml` (edit)
```yaml
    ports:
      - "8686:8000"
      - "5173:5173"
      - "8080:8080"
```
```bash
docker compose up -d app
```
- Reverb runs inside the `app` container, so `REVERB_HOST=localhost` works both for the app (same container) and for the browser (through the mapped port).

### 3. Make `CommentCreated` broadcast
`app/src/events/mod.rs` (edit): add the `broadcast` attribute to the event from lesson 28
```rust
#[derive(Event)]
#[event(broadcast(public = "posts.{post_id}"))]
pub struct CommentCreated {
    pub comment_id: i64,
    pub post_id: i64,
    pub user_id: i64,
}
```
- No extra dispatch needed: `post_comments::store` already dispatches `CommentCreated` since lesson 28. The logging listener still runs as before, and the event is also pushed to the `posts.{post_id}` channel ([broadcasting.md](../../../../docs/broadcasting.md#broadcasting-events)).
- Anyone can listen on a `public` channel, so the payload (`comment_id`, `post_id`, `user_id`) must be safe to make public.

### 4. Install and configure Echo
```bash
docker compose exec app npm install @laravel/echo-react laravel-echo pusher-js
```

`app/resources/js/app.tsx` (edit, add at the top of the file)
```tsx
import { configureEcho } from '@laravel/echo-react';

configureEcho({
    broadcaster: 'reverb',
    namespace: false,
});
```

### 5. Listen on the detail page
`app/resources/js/pages/Posts/Show.tsx` (edit)
```tsx
import { router } from '@inertiajs/react';
import { useEchoPublic } from '@laravel/echo-react';

// inside the component, once `post` is available:
useEchoPublic(`posts.${post.id}`, 'CommentCreated', () => {
    router.reload();
});
```
- `router.reload()` calls the `show` handler again to fetch the new comment list. It's the same approach `app.tsx` already uses when the server restarts.

## Check
```bash
docker compose exec app laravel reverb:start --debug
```
- Run the command above in a second terminal and leave it running.
- Open `http://localhost:8686/posts/1` in two tabs. Comment in tab A; after about a second tab B shows the new comment.
- The Reverb terminal (`--debug`) prints the message on the `posts.1` channel.

## Notes
- Inertia has [live props](../../../../docs/inertia.md#live-props) (`.live(inertia::on(&event)?)`), which reload props without `useEchoPublic`. That feature needs `@inertiajs/react` 3.11 or later; the app has 3.8.0 installed.
- If nothing shows up, check in order: is the queue worker running (`docker compose logs app | grep queue`), is `BROADCAST_CONNECTION` set to `reverb`, is port 8080 mapped.
- Private channels (`private = "..."`) also need an authorization callback in `src/routes/channels.rs` ([Authorizing subscriptions](../../../../docs/broadcasting.md#authorizing-subscriptions)).
