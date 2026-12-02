# Bài 14: Đăng nhập, đăng xuất ✅

**Docs:** [authentication.md — Marking pages](../../../docs/authentication.md#marking-pages), [authentication.md — Attempting a login](../../../docs/authentication.md#attempting-a-login), [authentication.md — Throttling login attempts](../../../docs/authentication.md#throttling-login-attempts), [authentication.md — Protecting routes](../../../docs/authentication.md#protecting-routes), [authentication.md — Logging out](../../../docs/authentication.md#logging-out)
**Commit:** `9cf8b38`, `5269373`

## Mục tiêu
- Có trang `/login` và `POST /logout`. Guest vào `/posts/create` bị chuyển sang `/login`.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/http/handlers/sessions.rs` (mới) | `create` (trang login), `store` (đăng nhập, rate limit), `destroy` (đăng xuất) |
| `app/src/routes/web.rs` | nhóm `RedirectIfAuthenticated` và nhóm `Authenticate` |
| `app/src/http/handlers/posts.rs` | `NewPost` → `#[validate(authenticated)]`, `index` có `#[laravel::auth::page(home)]` |
| `app/src/http/middleware/handle_inertia_requests.rs` | share `auth.user` cho mọi trang |
| `Auth/Login.tsx` (mới), `Posts/Index.tsx` | form login, nút Log in/Log out |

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

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| middleware `guest` | `RedirectIfAuthenticated` |
| middleware `auth` | `Authenticate` |
| `AuthenticatedSessionController` | module `sessions` (`create/store/destroy`) |
| `Auth::attempt()` | `auth.attempt(email, password).await` |
| `redirect()->intended()` | `Redirect::intended(handler, ())` |
| `auth()->user()` | `Authenticated<User>` / `Auth<User>` / `request.user()` |

- `#[laravel::auth::page(login)]` cho framework biết trang login ở đâu, để `Authenticate` gửi guest tới đó. `page(home)` là trang `RedirectIfAuthenticated` dùng cho user đã đăng nhập.
- Mật khẩu khai báo kiểu `laravel::hash::Password`, không phải `String`, nên không bị lộ ra log.
- Sai mật khẩu thì `attempt` trả lỗi validation trên field `email`. Quá 5 lần trong một phút thì bị khoá tạm.
- `ValidRequest<T>` dùng khi vừa cần input đã validate vừa cần `Request` (ví dụ để lấy IP).
- Trong test, `acting_as` gắn trên request (`app.post(...).acting_as(&user)`), không gắn trên `app`. Skill trong `.agents` ghi sai chỗ này.

## Lưu ý
- Tài khoản để đăng nhập:
  - `test@example.com` / `password` do seeder tạo.
  - `khien@example.com` / `123456` được insert thẳng bằng SQL, hash bằng `htpasswd -bnBC 12 "" 123456` (bcrypt `$2y$`). Bị mất nếu chạy `migrate:fresh`.
- Form login trên trình duyệt cần CSRF token. `curl` thì phải gửi kèm header `X-XSRF-TOKEN`, lấy từ cookie `XSRF-TOKEN`.

## Lệnh hay dùng
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email from users'
```
