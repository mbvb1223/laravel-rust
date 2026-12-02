# Lesson 6: Run `laravel dev` in the container ✅

**Docs:** [development.md — Running your application locally](../../../docs/development.md#running-your-application-locally)
**Commit:** `662fc2d`

## Goal
- `docker compose up -d` runs the app at http://localhost:8686, with hot reload for both Rust and React.

## What we did
| File | Change |
|---|---|
| `docker-compose.yml` | `working_dir: /workspace/app`, `command: laravel dev`, `ports`, `depends_on` |
| `app/.env` | `SERVER_HOST=0.0.0.0`, `APP_URL=http://localhost:8686` |
| `app/vite.config.ts` | Vite listens on `0.0.0.0`, HMR points at `localhost` |

```yaml
  app:
    working_dir: /workspace/app
    command: laravel dev
    ports:
      - "8686:8000"
      - "5173:5173"
    depends_on:
      - postgres
```

```ts
server: {
    host: '0.0.0.0',
    hmr: { host: 'localhost' },
},
```

## Key points
- **`laravel dev` runs 3 processes at once**, same as `npm run dev`:

  | Process | Actual command | What it does |
  |---|---|---|
  | server | `nodemon … cargo run` | web server on `:8000`, rebuilds when `src/`, `Cargo.toml`, `.env` change |
  | queue | `nodemon … cargo run -- queue:work` | worker that processes jobs |
  | vite | `vp dev` | frontend on `:5173`, hot reload |

  Like `composer run dev` in PHP (`artisan serve` + `queue:listen` + `vite`).
- **Why `0.0.0.0`:** by default the server and Vite only listen on `127.0.0.1` inside the container, so your machine can't reach them. Use `SERVER_HOST=0.0.0.0` for the server and `host: '0.0.0.0'` for Vite.
- **`hmr.host: 'localhost'`:** the URL written to `public/hot` must be one the browser can use (`localhost:5173`), not `0.0.0.0`.
- **What port 5173 is for:**
  1. The browser requests `localhost:8686`, and the Rust server returns HTML.
  2. The HTML contains `<script src="http://localhost:5173/resources/js/app.tsx">`.
  3. The browser loads JS/CSS from `:5173` and opens the HMR websocket.

  Production doesn't need 5173: `npm run build` writes static files to `public/build/`, and the Rust server serves them.
- `working_dir: /workspace/app` lets you run `docker compose exec app laravel migrate` directly, without `cd app`.
- When the host port changed to 8686, `APP_URL` had to change too.

## Handy commands
```bash
docker compose up -d
docker compose logs -f app
docker compose restart app
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8686
```
