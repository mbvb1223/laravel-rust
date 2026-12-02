# Optional: Redis

**Docs:** [redis.md — Introduction](../../../../docs/redis.md#introduction), [redis.md — Configuration](../../../../docs/redis.md#configuration), [redis.md — Running commands](../../../../docs/redis.md#running-commands), [cache.md — The Redis store](../../../../docs/cache.md#the-redis-store), [session.md — Redis sessions](../../../../docs/session.md#redis-sessions), [queues.md — Redis](../../../../docs/queues.md#redis)

## Goal
- Add a Redis service to Docker Compose.
- Count each post's views with `INCR` and show the count on the detail page.
- Move cache, sessions, and the queue from Postgres to Redis.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `Redis::incr("post:{$id}:views")` | `redis::incr(format!("post:{id}:views"), 1).await?` |
| `Redis::get('name')` | `redis::get("name").await?` (returns `Option<String>`) |
| `CACHE_STORE=redis` | Exactly the same; needs the `redis` Cargo feature |

- The app already has the `redis` feature enabled in `Cargo.toml`, so there's no rebuild for a missing feature.
- Each helper returns a specific Rust type: `incr` returns `isize`, `get` returns `Option<String>`, `exists` returns `bool`.
- Laravel only connects to Redis when the first command runs. A wrong configuration fails when a command runs, not at startup.

## Steps
### 1. The Redis service
`docker-compose.yml` (edit)
```yaml
services:
  app:
    # ...
    depends_on:
      - postgres
      - redis

  redis:
    image: redis:8-alpine
    ports:
      - "6379:6379"
```
```bash
docker compose up -d
```

`app/.env` (edit)
```ini
REDIS_URL=redis://redis:6379
```
- On the compose network, Redis's hostname is its service name `redis`, just like Postgres in lesson 4.

### 2. Count views
`app/src/http/handlers/posts.rs` (edit, in `show`)
```rust
use laravel::redis;

let views = redis::incr(format!("post:{}:views", post.id), 1).await?;

// add `views` to the props! of the Posts/Show page
```

`app/resources/js/pages/Posts/Show.tsx` (edit): add `views: number` to `Props` and show `{views} lượt xem`.

### 3. Move cache, sessions, and the queue to Redis
`app/.env` (edit)
```ini
CACHE_STORE=redis
SESSION_DRIVER=redis
QUEUE_CONNECTION=redis
```
- `nodemon` watches `.env`, so the server and queue worker restart on their own.
- The cache uses DB 1 (`REDIS_CACHE_DB`) and everything else uses DB 0 (`REDIS_DB`). Clearing the cache doesn't lose sessions or counters.

## Check
```bash
docker compose exec redis redis-cli get post:1:views
docker compose exec redis redis-cli keys '*'
docker compose exec redis redis-cli -n 1 keys '*'
```
- Refresh `/posts/1` a few times and the view count goes up. `redis-cli get post:1:views` returns the same number.
- After changing `SESSION_DRIVER`, everyone is logged out because the old sessions live in Postgres. Log in again and `keys '*'` shows a session key.
- Create a comment to produce a job (for example the lesson 30 notification): the job goes through Redis, and the Postgres `jobs` table gets no new row.

## Notes
- Keys you name yourself and the queue's keys have no prefix. If dev and staging share one Redis server, each environment needs its own `REDIS_DB` and `REDIS_CACHE_DB`.
- To go back to Postgres, set the 3 variables from step 3 back to `database`. The view counters stay in Redis.
- Every value in Redis is a string. To store a struct, `serde_json::to_string` it when writing and `from_str` it when reading ([Running commands](../../../../docs/redis.md#running-commands)).
