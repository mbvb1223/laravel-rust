# Lesson 36: Deploying a production image

**Docs:** [deployment.md — Building for production](../../../docs/deployment.md#building-for-production), [What goes on the server](../../../docs/deployment.md#what-goes-on-the-server), [Environment configuration](../../../docs/deployment.md#environment-configuration), [Running the server](../../../docs/deployment.md#running-the-server), [Health checks](../../../docs/deployment.md#health-checks), [Running migrations](../../../docs/deployment.md#running-migrations), [Queue workers and the scheduler](../../../docs/deployment.md#queue-workers-and-the-scheduler), [Behind a load balancer](../../../docs/deployment.md#behind-a-load-balancer), [logging.md — Formats](../../../docs/logging.md#formats), [scheduling.md — Running the scheduler locally](../../../docs/scheduling.md#running-the-scheduler-locally)

## Goal
- Build a production image containing the release binary, the built assets, and `resources/views`. No Rust, Node, or source code in the image.
- Try it locally with a separate `docker-compose.prod.yml`: `web`, `worker`, `scheduler`, and its own Postgres. The app opens at http://localhost:8787 and `/up` returns `200`.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| The image needs PHP-FPM + nginx + source + `vendor/` | The image needs just **one binary** + `public/`, `resources/views/`, `storage/` |
| `php artisan serve` / FPM | `./app` (running the binary with no arguments serves) |
| `php artisan migrate --force` | `./app migrate --force` (migrations are compiled into the binary) |
| `php artisan queue:work` | `./app queue:work` |
| cron `php artisan schedule:run` | cron `./app schedule:run` (or `schedule:work`) |
| `php artisan key:generate --show` | `laravel key:generate --show` |

- **The dev image differs from the production image:** the dev image (`docker/dev`) has Rust, Node, and the Laravel CLI, and runs `laravel dev`. The production image uses a multi-stage build: a Node stage builds assets, a Rust stage builds the binary, and the final stage copies only the results into `debian:trixie-slim`.
- **Release builds:** `cargo build --release` takes much longer, but the binary runs much faster. Always deploy release builds. The binary is named after the package in `Cargo.toml`, here `app`.
- **Required env vars:** `APP_ENV=production`, `APP_DEBUG=false`, `APP_KEY` (different from your dev key), `APP_URL`, `DATABASE_URL`. Inside a container you also need `SERVER_HOST=0.0.0.0`.
- **`APP_DEBUG=false` is mandatory:** if it's on, 500 error pages show error and request details to anyone.
- **Restart both the server and the workers on every deploy:** a worker runs exactly the code of the binary it was built with.

## Steps

### 1. Keep unneeded files out of the build context
`app/.dockerignore` (new)
```gitignore
.env
node_modules
target
public/build
public/hot
bootstrap/ssr
storage
```
- **`public/hot` must be excluded.** The Vite dev server creates this file. If it ends up in the image, the app thinks the Vite dev server is running and pages render blank.
- Exclude `.env` so secrets from your dev machine don't end up in the image.

### 2. Multi-stage Dockerfile
`docker/prod/Dockerfile` (new)
```dockerfile
FROM node:24-trixie-slim AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM rust:1-trixie AS binary
WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/build \
    cargo build --release --locked

FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home app
WORKDIR /app
COPY --from=binary /app/target/release/app ./app
COPY --from=assets /app/public ./public
COPY resources/views ./resources/views
RUN mkdir -p storage/app storage/logs && chown -R app:app storage
USER app
ENV APP_ENV=production \
    APP_DEBUG=false \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    LOG_FORMAT=json
EXPOSE 8000
HEALTHCHECK CMD curl -fsS http://127.0.0.1:8000/up || exit 1
CMD ["./app"]
```
- The `assets` stage only needs Node. CI builds assets with Node the same way (the `frontend` job).
- The two cache mounts keep downloaded crates and intermediate build output between builds. `app/.cargo/config.toml` puts `build-dir` in `{cargo-cache-home}/build`, i.e. `/usr/local/cargo/build`. That's also the directory the dev image mounts the `cargo-build` volume on. The final binary still ends up in `target/release/app`.
- `--locked` forces the build to use exactly the versions in `Cargo.lock`.
- Run the binary from the directory that contains `public/`, `resources/`, and `storage/` (`WORKDIR /app`). Otherwise you'd have to set `APP_BASE_PATH`.
- Run as the `app` user, not root. `storage/` is chowned to that user so it can write there.

### 3. The production env file
Generate a new key, different from your dev key:
```bash
docker compose exec app laravel key:generate --show
```
`docker/prod/app.env` (new, **do not commit**)
```ini
APP_NAME=Laravel
APP_KEY=base64:...paste the key you just generated...
APP_URL=http://localhost:8787
DB_CONNECTION=postgres
DATABASE_URL=postgres://postgres:secret@db/laravel
SESSION_DRIVER=database
CACHE_STORE=database
QUEUE_CONNECTION=database
FILESYSTEM_DISK=local
MAIL_MAILER=log
```
`.gitignore` at the repo root (edit): add
```gitignore
docker/prod/app.env
```
- Without a `.env`, Laravel uses defaults; the cache, for example, would be `memory`. So set `CACHE_STORE`, `SESSION_DRIVER`, and `QUEUE_CONNECTION` to `database` explicitly, so the web server and workers share data.

### 4. A compose file to try it out
`docker-compose.prod.yml` (new, at the repo root)
```yaml
name: laravel-rust-prod

services:
  web:
    build:
      context: app
      dockerfile: ../docker/prod/Dockerfile
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    ports:
      - "8787:8000"
    volumes:
      - storage:/app/storage
    depends_on:
      - db

  worker:
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    command: ["./app", "queue:work"]
    volumes:
      - storage:/app/storage
    depends_on:
      - db

  scheduler:
    image: laravel-rust-app:prod
    env_file: docker/prod/app.env
    command: ["./app", "schedule:work"]
    depends_on:
      - db

  db:
    image: postgres:18-alpine
    environment:
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: laravel
    volumes:
      - pgdata:/var/lib/postgresql

volumes:
  storage:
  pgdata:
```
- `name: laravel-rust-prod` separates this project from the dev environment (`laravel-rust`). Their containers, networks, and volumes don't collide.
- Only the `web` service has `build`. `worker` and `scheduler` reuse the `laravel-rust-app:prod` image tag, so build it before `up`.
- The `storage` volume keeps uploaded files (lesson 27) across container re-creation.
- Hard-coding the `secret` password in the file is only acceptable for a local trial. Real production uses a managed database and the platform's secrets.

### 5. Build, migrate, run
```bash
docker compose -f docker-compose.prod.yml build web
docker compose -f docker-compose.prod.yml up -d db
docker compose -f docker-compose.prod.yml run --rm web ./app migrate --force
docker compose -f docker-compose.prod.yml up -d
```
- The first build takes a few minutes because it compiles a release build from scratch. Later builds are faster thanks to the cache mounts.
- In production, `migrate` asks for confirmation before running, so deploy scripts must add `--force`. When deploying to several servers, run `migrate` on **one** server only.

## Check
```bash
docker images laravel-rust-app:prod
curl -i http://localhost:8787/up
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs web | head
```
- `/up` returns `200`. `ps` shows `web` as `healthy` after about 30 seconds.
- The production image is only about 100–200 MB, versus several GB for the dev image.
- Logs are JSON, one object per line (`LOG_FORMAT=json`), which suits log aggregation systems.
- Open http://localhost:8787/register, create an account, then create a post. The production DB starts empty, with no seed data.
- Clean up: `docker compose -f docker-compose.prod.yml down -v`. The `-v` flag also deletes the production DB volume.

## Notes
- If the container reports `error while loading shared libraries: libssl...`, the binary links dynamically to OpenSSL. Add `libssl3t64` to the `apt-get install`. The docs don't say which system libraries the runtime needs. You can check with `docker compose -f docker-compose.prod.yml run --rm web ldd ./app`.
- Behind a load balancer or HTTPS proxy, configure `middleware.trust_proxies([...])` in `src/app.rs` so `request.ip()` returns the real client IP and generated URLs use `https://`.
- The docs describe running the scheduler with cron (`* * * * * ./app schedule:run`); `schedule:work` is mentioned only for local use. The docs don't say how to do it in a container; this lesson uses `schedule:work` for simplicity.
- A local `storage/` directory belongs to a single server, and many platforms wipe it on every deploy. In production, store uploads on an S3 disk ([filesystem.md](../../../docs/filesystem.md#s3-compatible-disks)).
- With Inertia SSR, build with `npm run build:ssr`, also copy `bootstrap/ssr/`, set `INERTIA_SSR=true`, and the runtime image needs Node.
- If you'd rather not manage servers, use Laravel Cloud: the build command is `cargo build --release` + `npm ci && npm run build`, and the deploy command is `app migrate --force`.
