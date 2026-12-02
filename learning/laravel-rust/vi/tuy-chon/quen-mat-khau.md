# Tuỳ chọn: Quên mật khẩu

**Docs:** [passwords.md — Preparing your application](../../../../docs/passwords.md#preparing-your-application), [passwords.md — Routing](../../../../docs/passwords.md#routing), [passwords.md — Sending reset links](../../../../docs/passwords.md#sending-reset-links), [passwords.md — Resetting the password](../../../../docs/passwords.md#resetting-the-password), [authentication.md — Marking pages](../../../../docs/authentication.md#marking-pages), [mail.md](../../../../docs/mail.md)

## Mục tiêu
- Nhập email ở `/forgot-password` để nhận link (ở local, link nằm trong log), mở link đặt mật khẩu mới rồi đăng nhập lại được.

## Kiến thức mới
| Laravel PHP (Breeze) | Laravel for Rust |
|---|---|
| `PasswordResetLinkController` | `password_reset_links::create/store` |
| `NewPasswordController` | `new_passwords::create/store` |
| `Password::sendResetLink($request->only('email'))` | `passwords.send_reset_link(&form.email).await?` |
| `Password::reset(...)` | `passwords.reset(&form.email, &form.token, &form.password).await?` |

- Extractor `Passwords<User>` lo việc tạo token, gửi mail và kiểm tra token. Bạn chỉ viết route và form.
- Email không tồn tại thì không gửi gì nhưng vẫn trả cùng một thông báo, để người ngoài không dò được email nào có tài khoản.
- Token chỉ dùng được một lần, hết hạn sau 60 phút. Mail reset được queue, nên cần queue worker (`laravel dev` đã chạy).

## Các bước
### 1. Cho `User` làm người nhận mail
- Nếu bài 30 chưa thêm `impl From<&User> for Address` vào `app/src/models/user.rs` thì thêm theo [Preparing your application](../../../../docs/passwords.md#preparing-your-application).

### 2. Handler gửi link
`app/src/http/handlers/password_reset_links.rs` (mới)
```rust
use laravel::auth::Passwords;
use laravel::inertia::{self, Page};
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct ForgotPassword {
    #[validate(required, email)]
    email: String,
}

pub async fn create() -> Page {
    inertia::render("Auth/ForgotPassword", ())
}

pub async fn store(passwords: Passwords<User>, Valid(form): Valid<ForgotPassword>) -> laravel::Result<Redirect> {
    passwords.send_reset_link(&form.email).await?;

    Ok(Redirect::back().with("status", "If that email has an account, we've sent it a reset link."))
}
```

### 3. Handler đặt mật khẩu mới
`app/src/http/handlers/new_passwords.rs` (mới)
```rust
use laravel::auth::Passwords;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::http::handlers::sessions;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct ResetPassword {
    #[validate(required)]
    token: String,
    #[validate(required, email)]
    email: String,
    #[validate(required, password, confirmed)]
    password: Password,
}

#[laravel::query]
pub struct ResetLink {
    #[default]
    email: String,
}

#[laravel::auth::page(reset_password)]
pub async fn create(Params(token): Params<String>, Query(ResetLink { email }): Query<ResetLink>) -> Page {
    inertia::render("Auth/ResetPassword", props! { "token" => token, "email" => email })
}

pub async fn store(passwords: Passwords<User>, Valid(form): Valid<ResetPassword>) -> laravel::Result<Redirect> {
    passwords.reset(&form.email, &form.token, &form.password).await?;

    Ok(redirect!(sessions::create).with("status", "Your password has been reset."))
}
```
- `#[laravel::auth::page(reset_password)]` cho Laravel biết trang dùng để tạo link trong email. Thêm `pub mod new_passwords;` và `pub mod password_reset_links;` vào `handlers/mod.rs`.

### 4. Route trong nhóm guest
`app/src/routes/web.rs` (sửa, trong group `RedirectIfAuthenticated`)
```rust
route.get("/forgot-password", password_reset_links::create);
route.post("/forgot-password", password_reset_links::store);
route.get("/reset-password/{token}", new_passwords::create);
route.post("/reset-password", new_passwords::store);
```

### 5. Hai trang React
- `app/resources/js/pages/Auth/ForgotPassword.tsx`: `<Form action="/forgot-password" method="post">` có input `email` và hiện `errors.email`. Hiện thêm shared prop `status` (`usePage().props.status`) khi có giá trị.
- `app/resources/js/pages/Auth/ResetPassword.tsx`: nhận props `token`, `email`. `<Form action="/reset-password" method="post">` gồm `<input type="hidden" name="token" value={token} />`, `<input name="email" defaultValue={email} readOnly autoComplete="username" />`, `password`, `password_confirmation`, và hiện `errors.email`, `errors.password`.
- `Auth/Login.tsx`: thêm `<Link href="/forgot-password">Quên mật khẩu?</Link>`.

## Kiểm tra
```bash
docker compose logs -f app | grep -A3 "Reset your password"
```
- Vào `/forgot-password`, nhập `khien@example.com`. Trang hiện thông báo "If that email has an account…".
- Log của queue worker in ra email (mailer `log`), copy link `http://localhost:8686/reset-password/...?email=...` trong đó.
- Mở link, nhập mật khẩu mới hai lần. Bạn được chuyển về `/login`, và đăng nhập bằng mật khẩu mới thành công.
- Mở lại đúng link đó lần nữa: báo lỗi "This password reset token is invalid." ở field email.

## Lưu ý
- Token lưu trong cache mặc định (`CACHE_STORE=database`). Gửi lại trong 60 giây thì không có email mới.
- Đổi nội dung email: copy template ra `resources/views/vendor/laravel/auth/reset-password.html` ([Customizing the reset email](../../../../docs/passwords.md#customizing-the-reset-email)).
