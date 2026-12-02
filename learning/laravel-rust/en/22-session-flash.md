# Lesson 22: Session and flash messages

**Docs:** [inertia.md — Flash data](../../../docs/inertia.md#flash-data), [session.md — Flash data](../../../docs/session.md#flash-data), [responses.md — Redirecting with flashed session data](../../../docs/responses.md#redirecting-with-flashed-session-data), [session.md — Interacting with the session](../../../docs/session.md#interacting-with-the-session)

## Goal
- After creating, editing or deleting a post, the next page shows a message ("Đã tạo bài.").
- The message shows only once: reloading the page or pressing Back doesn't bring it back.
- A shared `AppLayout` shows the message on every posts page.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `session()->flash('status', '…')` | `session.flash("status", "…")` (`Session` extractor) |
| `redirect()->back()->with('status', '…')` | `Redirect::back().with("status", "…")` |
| `->with('toast', '…')` then sharing `flash` yourself in `HandleInertiaRequests` | `inertia::flash("toast", "…")?` |
| `session('status')` in Blade | `session.get::<String>("status")` |
| `usePage().props.flash.toast` | `usePage().flash.toast` (a separate field, not in props) |

- **Flash** data lives only until the next request, then Laravel deletes it. It fits "Saved" style messages.
- There are two ways to flash, and **for Inertia pages prefer `inertia::flash`**:
  - `Redirect::with` / `session.flash` write to the session. An Inertia page can only read the value if you share that key as a prop yourself. The current middleware already shares the `status` key (`handle_inertia_requests.rs`).
  - `inertia::flash` puts the value in the page's `flash` field, outside props. Pressing Back in the browser doesn't show the message again.
- `inertia::flash` returns a `Result`, so it needs `?`.
- The frontend receives flash values as `unknown`, so check `typeof toast === 'string'` before rendering.

## Steps
### 1. Flash in the posts handlers
`app/src/http/handlers/posts.rs` (edit): add an `inertia::flash(...)?;` line right before `Ok(redirect!(...))` in `store`, `update` and `destroy`. The file already has `use laravel::inertia::{self, ...}`, so `inertia::flash` works as is.
```rust
pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;

    inertia::flash("toast", "Đã tạo bài.")?;

    Ok(redirect!(show, &post))
}
```
```rust
// in update, before Ok(redirect!(show, &post))
inertia::flash("toast", "Đã lưu thay đổi.")?;
```
```rust
pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    post.delete().await?;

    inertia::flash("toast", "Đã xoá bài.")?;

    Ok(redirect!(index))
}
```
- Keep the bodies of `store`/`update` from lessons 17–18; only add the `inertia::flash` line.

### 2. A shared layout that shows the message
`app/resources/js/layouts/AppLayout.tsx` (new)
```tsx
import { usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

export default function AppLayout({ children }: { children: ReactNode }) {
    const { toast } = usePage().flash;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {typeof toast === 'string' && (
                <div role="status" className="rounded bg-green-50 px-4 py-2 text-sm text-green-800">
                    {toast}
                </div>
            )}
            {children}
        </main>
    );
}
```
- A layout is a plain React component wrapping the page content, like `@extends('layouts.app')` in Blade.

### 3. Use the layout in the posts pages
`app/resources/js/pages/Posts/Index.tsx` and `Posts/Show.tsx` (edit): replace the outermost `<main className="mx-auto max-w-2xl ...">` tag with `<AppLayout>`.
```tsx
import AppLayout from '../../layouts/AppLayout';

export default function Index({ posts }: Props) {
    // ...
    return (
        <AppLayout>
            {/* keep the old content inside <main> as is */}
        </AppLayout>
    );
}
```
- Do the same for `Posts/Create.tsx` and `Posts/Edit.tsx` if you want the whole app to share the frame.

### 4. (Extra reading) Flashing through the session
Not required, just to see the difference:
```rust
use laravel::prelude::*;

pub async fn destroy(/* ... */) -> laravel::Result<Redirect> {
    // ...
    Ok(redirect!(index).with("status", "Đã xoá bài."))
}
```
- This value goes into the `status` session key. `HandleInertiaRequests::share` reads that key and sends it down as the `status` prop; the page reads it with `usePage().props.status`.
- Props live in the browser history, so pressing Back can show the message again. That's why the docs recommend `inertia::flash` for Inertia pages.

## Check
```bash
docker compose exec app laravel route:list --path=posts
```
- Log in and create a new post: the detail page shows "Đã tạo bài." in a green box.
- Reload the page (F5): the message is gone.
- Delete a post: you're back on `/posts` with "Đã xoá bài.". Press Back then Forward: the message doesn't come back.
- DevTools → Network → pick an Inertia request (has the `X-Inertia` header) → Response: the JSON has a `flash: { "toast": "…" }` field outside `props`.

## Notes
- If a form submission fails validation, `inertia::flash` never runs, so there's no message. Errors still show through `errors` as before.
- To flash on the page being rendered without a redirect: `inertia::render(...).flash("toast", "...")`; see [inertia.md — Flash data](../../../docs/inertia.md#flash-data).
- `session.now("status", ...)` flashes for the current request only. `session.reflash()` / `session.keep([...])` keep flash data for one more request ([session.md — Flash data](../../../docs/session.md#flash-data)).
