# Lesson 7: Your first route ✅

**Docs:** [routing.md — Basic routing](../../../docs/routing.md#basic-routing), [routing.md — Route parameters](../../../docs/routing.md#route-parameters), [routing.md — Listing your routes](../../../docs/routing.md#listing-your-routes)
**Commit:** `8cf42bf`

## Goal
- `GET /hello/{name}` returns the string `Hello <name>`.

## What we did
| File | Change |
|---|---|
| `app/src/routes/web.rs` | a route using a closure |

```rust
pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/hello/{name}", async |Params(name): Params<String>| format!("Hello {name}"));

    route.fallback(async || laravel::abort(404));
}
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `Route::get('/hello/{name}', fn ($name) => …)` | `route.get("/hello/{name}", async \|Params(name): Params<String>\| …)` |
| `php artisan route:list` | `laravel route:list` |

- `{name}` captures one URL segment. `Params<T>` parses it into type `T`. If it can't be parsed (e.g. `/users/abc` with `Params<u64>`), the response is a 404 and the handler never runs.
- For several parameters use a tuple: `Params((post, comment)): Params<(u64, u64)>`.
- The closure is `async`. Any type that implements a response can be returned, for example `String`.
- No restart needed: `nodemon` sees `src/` change and rebuilds on its own (about 6–8s).

## Handy commands
```bash
curl http://localhost:8686/hello/Khien
docker compose exec app laravel route:list
docker compose logs app --since 1m | grep -E 'Finished|error'
```
