# Tuỳ chọn: Xác thực email

**Docs:** [verification.md — Setting up verification](../../../../docs/verification.md#setting-up-verification), [verification.md — Sending verification links](../../../../docs/verification.md#sending-verification-links), [verification.md — Verifying the email](../../../../docs/verification.md#verifying-the-email), [verification.md — Requiring a verified email](../../../../docs/verification.md#requiring-a-verified-email), [rate-limiting.md — Throttling routes](../../../../docs/rate-limiting.md#throttling-routes)

## Mục tiêu
- User mới đăng ký nhận email có link xác thực (ở local, link nằm trong log). Chưa xác thực thì không viết được bài hay comment, mà bị chuyển tới trang nhắc kiểm tra hộp thư.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `implements MustVerifyEmail` | `#[derive(Authenticatable, MustVerifyEmail)]` |
| middleware `verified` | `RequireVerifiedEmail` |
| `$request->fulfill()` | `verification.verify().await?` |
| `$user->sendEmailVerificationNotification()` | `verification.send_link(&user).await?` |

- Link xác thực là signed URL, hết hạn sau 60 phút và gắn với email hiện tại. `send_link` bỏ qua user đã xác thực. Test User và Khien đã có `email_verified_at`, chỉ tài khoản đăng ký mới phải xác thực.

## Các bước
### 1. Model `User`
`app/src/models/user.rs` (sửa)
```rust
use laravel::auth::{Authenticatable, MustVerifyEmail, RememberToken};

#[model]
#[derive(Authenticatable, MustVerifyEmail)]
pub struct User {
    // giữ nguyên các field
}
```
- Nếu bài 30 chưa thêm `impl From<&User> for Address` thì thêm theo [Setting up verification](../../../../docs/verification.md#setting-up-verification).

### 2. Handler
`app/src/http/handlers/verification.rs` (mới)
```rust
use laravel::auth::{EmailVerification, MustVerifyEmail};
use laravel::inertia::{self, props};
use laravel::prelude::*;

use crate::http::handlers::posts;
use crate::models::User;

#[laravel::auth::page(verification_notice)]
pub async fn notice(user: Authenticated<User>) -> Response {
    if user.has_verified_email() {
        return Redirect::intended(posts::index, ()).into_response();
    }

    inertia::render("Auth/VerifyEmail", props! { "email" => &user.email }).into_response()
}

pub async fn resend(user: Authenticated<User>, verification: EmailVerification<User>) -> laravel::Result<Redirect> {
    if user.has_verified_email() {
        return Ok(Redirect::intended(posts::index, ()));
    }

    verification.send_link(&user).await?;

    Ok(Redirect::back().with("status", "We've sent you a new verification link."))
}

#[laravel::auth::page(verify_email)]
pub async fn verify(verification: EmailVerification<User>) -> laravel::Result<Redirect> {
    verification.verify().await?;

    Ok(Redirect::intended(posts::index, ()).with("status", "Your email is verified."))
}
```
- `notice` trả `Response` vì một nhánh redirect, một nhánh render. Nhớ thêm `pub mod verification;` vào `handlers/mod.rs`.

### 3. Gửi link khi đăng ký
`app/src/http/handlers/registrations.rs` (sửa, trong `store`)
```rust
use laravel::auth::EmailVerification;

pub async fn store(
    auth: Auth<User>,
    verification: EmailVerification<User>,
    Valid(form): Valid<NewUser>,
) -> laravel::Result<Redirect> {
    // create! user và auth.login(&user) như bài 21...
    verification.send_link(&user).await?;

    Ok(redirect!(posts::index))
}
```

### 4. Route
`app/src/routes/web.rs` (sửa)
```rust
use laravel::auth::{Authenticate, RedirectIfAuthenticated, RequireVerifiedEmail};
use laravel::http::middleware::Throttle;

route.middleware(Authenticate).group(|route| {
    route.get("/verify-email", verification::notice);
    route
        .post("/verify-email", verification::resend)
        .middleware(Throttle::per_minute(6).bucket("verification-resend"));
    route
        .get("/verify-email/{id}/{hash}", verification::verify)
        .middleware(Throttle::per_minute(6).bucket("verification-verify"));
    route.post("/logout", sessions::destroy);
});

route.middleware(Authenticate).middleware(RequireVerifiedEmail).group(|route| {
    // các route tạo/sửa/xoá bài và comment chuyển vào đây
});
```

### 5. Trang nhắc xác thực
`app/resources/js/pages/Auth/VerifyEmail.tsx` (mới): hiện "Chúng tôi đã gửi link tới {email}", hiện shared prop `status`, và có `<Form action="/verify-email" method="post">` với nút "Gửi lại link".

## Kiểm tra
```bash
docker compose logs -f app | grep -A3 "Verify your email"
```
- Đăng ký tài khoản mới rồi vào `/posts/create`: bị chuyển tới `/verify-email`. Copy link `http://localhost:8686/verify-email/<id>/<hash>?...` trong log rồi mở: được chuyển về trang đang muốn vào, kèm thông báo "Your email is verified."
- `select email, email_verified_at from users` thấy cột `email_verified_at` đã có giá trị.

## Lưu ý
- Link hết hạn hoặc bị sửa thì trả `403`. Muốn redirect kèm thông báo thì bắt `InvalidSignature` / `InvalidVerificationLink` ([Verifying the email](../../../../docs/verification.md#verifying-the-email)). Có trang đổi email thì đặt `email_verified_at: None` và gửi lại link ([Changing a user's email](../../../../docs/verification.md#changing-the-email)).
