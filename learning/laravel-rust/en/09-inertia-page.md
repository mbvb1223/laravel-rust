# Lesson 9: A React page with Inertia ✅

**Docs:** [inertia.md — Rendering pages](../../../docs/inertia.md#rendering-pages), [inertia.md — Props](../../../docs/inertia.md#props), [inertia.md — Shared data](../../../docs/inertia.md#shared-data)
**Commit:** `0bbc6e8`, `c5f023c`

## Goal
- `/hello/{name}` renders the React page `Hello` instead of returning a text string.

## What we did
| File | Change |
|---|---|
| `app/src/http/handlers/hello.rs` | returns a `Page` |
| `app/resources/js/pages/Hello.tsx` (new) | component that takes a `name` prop |

```rust
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> Page {
    inertia::render("Hello", props! { name })
}
```

```tsx
interface Props {
    name: string;
}

export default function Hello({ name }: Props) {
    return <h1 className="text-2xl font-medium">Hello {name}</h1>;
}
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `Inertia::render('Hello', ['name' => $name])` | `inertia::render("Hello", props! { name })` |
| `HandleInertiaRequests::share()` | `impl inertia::Middleware for HandleInertiaRequests { async fn share … }` |

- `"Hello"` maps to `resources/js/pages/Hello.tsx`, and `"Posts/Index"` maps to `pages/Posts/Index.tsx`.
- `props! { name }` uses the variable name as the key. For a different key write `key => value`. Keys keep their exact casing; nothing is converted to camelCase.
- A page with no props takes `()`: `inertia::render("Posts/Create", ())`.
- A request with the `X-Inertia: true` header gets JSON (`component`, `props`, `url`) instead of HTML. Call it with `curl` and that header to see what the server sends.

## Notes
- **Clash with a shared prop:** the Inertia middleware sends `name` (the app name) to every page. The `Hello` page's `name` prop overrides it. Pick a different prop name (e.g. `greeting`) if you'll need the app name later.
- **"Element type is invalid … got: object" error:** Vite once cached an empty version of `Posts/Index.tsx`.
  - Cause: the file was overwritten with `cat > file` (truncate, then write). Vite read it while it was still empty and missed the later write, because the events go through the bind mount from macOS into the container.
  - The resolver in `app.tsx` returns `module.default ?? module`. An empty module has no `default`, so React received an object.
  - Fix: `touch` the file or `docker compose restart app`. Check with:
    ```bash
    curl -s http://localhost:5173/resources/js/pages/Posts/Index.tsx | grep 'export default'
    ```

## Handy commands
```bash
curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' http://localhost:8686/hello/Khien
docker compose exec app npm run types:check
```
