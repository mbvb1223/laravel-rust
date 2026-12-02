# Optional: Password reset

**Docs:** [passwords.md — Preparing your application](../../../../docs/passwords.md#preparing-your-application), [passwords.md — Routing](../../../../docs/passwords.md#routing), [passwords.md — Sending reset links](../../../../docs/passwords.md#sending-reset-links), [passwords.md — Resetting the password](../../../../docs/passwords.md#resetting-the-password), [authentication.md — Marking pages](../../../../docs/authentication.md#marking-pages), [mail.md](../../../../docs/mail.md)

## Goal
- Enter an email at `/forgot-password` to get a link (locally, the link is in the log), open it to set a new password, then log in again.

## What's new
| Laravel PHP (Breeze) | Laravel for Rust |
|---|---|
| `PasswordResetLinkController` | `password_reset_links::create/store` |
| `NewPasswordController` | `new_passwords::create/store` |
| `Password::sendResetLink($request->only('email'))` | `passwords.send_reset_link(&form.email).await?` |
| `Password::reset(...)` | `passwords.reset(&form.email, &form.token, &form.password).await?` |

- The `Passwords<User>` extractor creates the token, sends the mail, and checks the token. You only write the routes and forms.
- For an unknown email nothing is sent, but the same message is returned, so outsiders can't probe which emails have accounts.
- A token can be used once and expires after 60 minutes. The reset mail is queued, so a queue worker is needed (`laravel dev` already runs one).

## Steps
### 1. Make `User` a mail recipient
- If lesson 30 hasn't already added `impl From<&User> for Address` to `app/src/models/user.rs`, add it following [Preparing your application](../../../../docs/passwords.md#preparing-your-application).

### 2. Handler that sends the link
`app/src/http/handlers/password_reset_links.rs` (new)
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

### 3. Handler that sets the new password
`app/src/http/handlers/new_passwords.rs` (new)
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
- `#[laravel::auth::page(reset_password)]` tells Laravel which page to use when building the link in the email. Add `pub mod new_passwords;` and `pub mod password_reset_links;` to `handlers/mod.rs`.

### 4. Routes in the guest group
`app/src/routes/web.rs` (edit, inside the `RedirectIfAuthenticated` group)
```rust
route.get("/forgot-password", password_reset_links::create);
route.post("/forgot-password", password_reset_links::store);
route.get("/reset-password/{token}", new_passwords::create);
route.post("/reset-password", new_passwords::store);
```

### 5. Two React pages
- `app/resources/js/pages/Auth/ForgotPassword.tsx`: a `<Form action="/forgot-password" method="post">` with an `email` input that shows `errors.email`. Also show the shared `status` prop (`usePage().props.status`) when it has a value.
- `app/resources/js/pages/Auth/ResetPassword.tsx`: takes `token` and `email` props. A `<Form action="/reset-password" method="post">` with `<input type="hidden" name="token" value={token} />`, `<input name="email" defaultValue={email} readOnly autoComplete="username" />`, `password`, `password_confirmation`, and shows `errors.email` and `errors.password`.
- `Auth/Login.tsx`: add `<Link href="/forgot-password">Quên mật khẩu?</Link>`.

## Check
```bash
docker compose logs -f app | grep -A3 "Reset your password"
```
- Go to `/forgot-password` and enter `khien@example.com`. The page shows the "If that email has an account…" message.
- The queue worker log prints the email (the `log` mailer); copy the `http://localhost:8686/reset-password/...?email=...` link from it.
- Open the link and enter the new password twice. You're sent to `/login`, and logging in with the new password works.
- Open the same link again: you get "This password reset token is invalid." on the email field.

## Notes
- Tokens are stored in the default cache (`CACHE_STORE=database`). Requesting again within 60 seconds doesn't send a new email.
- To change the email's content, copy the template to `resources/views/vendor/laravel/auth/reset-password.html` ([Customizing the reset email](../../../../docs/passwords.md#customizing-the-reset-email)).
