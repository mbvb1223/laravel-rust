# Lesson 14: Log in, log out ✅

**Docs:** [authentication.md — Marking pages](../../../docs/authentication.md#marking-pages), [authentication.md — Attempting a login](../../../docs/authentication.md#attempting-a-login), [authentication.md — Throttling login attempts](../../../docs/authentication.md#throttling-login-attempts), [authentication.md — Protecting routes](../../../docs/authentication.md#protecting-routes), [authentication.md — Logging out](../../../docs/authentication.md#logging-out)
**Commit:** `9cf8b38`, `5269373`

## Goal
- A `/login` page and `POST /logout`. Guests who open `/posts/create` are sent to `/login`.

## What we did
| File | Change |
|---|---|
| `app/src/http/handlers/sessions.rs` (new) | `create` (login page), `store` (log in, rate limited), `destroy` (log out) |
| `app/src/routes/web.rs` | `RedirectIfAuthenticated` group and `Authenticate` group |
| `app/src/http/handlers/posts.rs` | `NewPost` → `#[validate(authenticated)]`, `index` gets `#[laravel::auth::page(home)]` |
| `app/src/http/middleware/handle_inertia_requests.rs` | shares `auth.user` with every page |
| `Auth/Login.tsx` (new), `Posts/Index.tsx` | login form, Log in/Log out buttons |

```rust
route.middleware(RedirectIfAuthenticated).group(|route| {
    route.get("/login", sessions::create);
    route.post("/login", sessions::store);
});

route.middleware(Authenticate).group(|route| {
    route.get("/posts/create", posts::create);
    route.post("/posts", posts::store);
    route.post("/logout", sessions::destroy);
});
```

```rust
pub async fn store(auth: Auth<User>, login: ValidRequest<Login>) -> laravel::Result<Redirect> {
    let limit = Limit::per_minute(5);
    let key = format!("login:{}|{}", login.email, login.request().ip());

    rate_limit::check(&key, limit).await??;

    if let Err(error) = auth.attempt(&login.email, &login.password).await {
        rate_limit::hit(&key, limit).await?;
        return Err(error);
    }

    rate_limit::clear(&key).await?;

    Ok(Redirect::intended(posts::index, ()))
}
```

## Key points
| Laravel PHP | Laravel for Rust |
|---|---|
| `guest` middleware | `RedirectIfAuthenticated` |
| `auth` middleware | `Authenticate` |
| `AuthenticatedSessionController` | `sessions` module (`create/store/destroy`) |
| `Auth::attempt()` | `auth.attempt(email, password).await` |
| `redirect()->intended()` | `Redirect::intended(handler, ())` |
| `auth()->user()` | `Authenticated<User>` / `Auth<User>` / `request.user()` |

- `#[laravel::auth::page(login)]` tells the framework where the login page is, so `Authenticate` can send guests there. `page(home)` is where `RedirectIfAuthenticated` sends users who are already logged in.
- The password field has type `laravel::hash::Password`, not `String`, so it never leaks into logs.
- A wrong password makes `attempt` return a validation error on the `email` field. More than 5 tries in a minute locks the form temporarily.
- Use `ValidRequest<T>` when you need both the validated input and the `Request` (for example, to read the IP).
- In tests, `acting_as` goes on the request (`app.post(...).acting_as(&user)`), not on `app`. The skill in `.agents` gets this wrong.

## Notes
- Accounts for logging in:
  - `test@example.com` / `password`, created by the seeder.
  - `khien@example.com` / `123456`, inserted directly with SQL and hashed with `htpasswd -bnBC 12 "" 123456` (bcrypt `$2y$`). It's lost if you run `migrate:fresh`.
- The login form needs a CSRF token in the browser. With `curl`, send an `X-XSRF-TOKEN` header taken from the `XSRF-TOKEN` cookie.

## Handy commands
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email from users'
```
