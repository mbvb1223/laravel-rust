# Lesson 8: Handlers ✅

**Docs:** [handlers.md — Basic handlers](../../../docs/handlers.md#basic-handlers), [handlers.md — Handlers and routes](../../../docs/handlers.md#handlers-and-routes)
**Commit:** `0ad8b6a`

## Goal
- Turn the closure from lesson 7 into a `hello::show` handler in `src/http/handlers/`.

## What we did
| File | Change |
|---|---|
| `app/src/http/handlers/hello.rs` (new) | `show` function |
| `app/src/http/handlers/mod.rs` | `pub mod hello;` |
| `app/src/routes/web.rs` | `route.get("/hello/{name}", hello::show);` |

```rust
use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> String {
    format!("Hello {name}")
}
```

## Key points
- **A handler is a controller**, minus the class: each module holds standalone `async` functions.

  | Laravel PHP | Laravel for Rust |
  |---|---|
  | `PostController.php` | `src/http/handlers/posts.rs` |
  | the class's `index` method | `pub async fn index` |
  | `[PostController::class, 'index']` | `posts::index` |
  | `StorePostRequest` (FormRequest) | `#[laravel::input]` struct + `Valid<T>` |
  | `redirect()->route('posts.index')` | `redirect!(index)` |

- **Dependencies are function parameters (extractors):** `Params`, `Valid`, `Authenticated<User>`, models… There's no `$this` and no state shared between actions.
- **Return types are checked at compile time:** returning the wrong type won't build.
- **`mod.rs` must declare the module:** Rust only compiles modules declared with `pub mod`.
- App convention: one module per resource, actions named after CRUD (`index/show/create/store/edit/update/destroy`).

## Handy commands
```bash
docker compose exec app laravel route:list   # GET|HEAD /hello/{name}  hello::show
curl http://localhost:8686/hello/Khien
```
