# Optional: Email verification

**Docs:** [verification.md — Setting up verification](../../../../docs/verification.md#setting-up-verification), [verification.md — Sending verification links](../../../../docs/verification.md#sending-verification-links), [verification.md — Verifying the email](../../../../docs/verification.md#verifying-the-email), [verification.md — Requiring a verified email](../../../../docs/verification.md#requiring-a-verified-email), [rate-limiting.md — Throttling routes](../../../../docs/rate-limiting.md#throttling-routes)

## Goal
- A newly registered user gets an email with a verification link (locally, the link is in the log). Until they verify, they can't write posts or comments and are sent to a page asking them to check their inbox.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `implements MustVerifyEmail` | `#[derive(Authenticatable, MustVerifyEmail)]` |
| `verified` middleware | `RequireVerifiedEmail` |
| `$request->fulfill()` | `verification.verify().await?` |
| `$user->sendEmailVerificationNotification()` | `verification.send_link(&user).await?` |

- The verification link is a signed URL that expires after 60 minutes and is tied to the current email. `send_link` skips users who are already verified. Test User and Khien already have `email_verified_at`; only newly registered accounts need to verify.

## Steps
### 1. The `User` model
`app/src/models/user.rs` (edit)
```rust
use laravel::auth::{Authenticatable, MustVerifyEmail, RememberToken};

#[model]
#[derive(Authenticatable, MustVerifyEmail)]
pub struct User {
    // fields unchanged
}
```
- If lesson 30 hasn't already added `impl From<&User> for Address`, add it following [Setting up verification](../../../../docs/verification.md#setting-up-verification).

### 2. Handler
`app/src/http/handlers/verification.rs` (new)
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
- `notice` returns `Response` because one branch redirects and the other renders. Remember to add `pub mod verification;` to `handlers/mod.rs`.

### 3. Send the link on registration
`app/src/http/handlers/registrations.rs` (edit, in `store`)
```rust
use laravel::auth::EmailVerification;

pub async fn store(
    auth: Auth<User>,
    verification: EmailVerification<User>,
    Valid(form): Valid<NewUser>,
) -> laravel::Result<Redirect> {
    // create! the user and auth.login(&user) as in lesson 21...
    verification.send_link(&user).await?;

    Ok(redirect!(posts::index))
}
```

### 4. Routes
`app/src/routes/web.rs` (edit)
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
    // move the create/edit/delete post and comment routes in here
});
```

### 5. The verification notice page
`app/resources/js/pages/Auth/VerifyEmail.tsx` (new): shows "Chúng tôi đã gửi link tới {email}", shows the shared `status` prop, and has a `<Form action="/verify-email" method="post">` with a "Gửi lại link" button.

## Check
```bash
docker compose logs -f app | grep -A3 "Verify your email"
```
- Register a new account and go to `/posts/create`: you're sent to `/verify-email`. Copy the `http://localhost:8686/verify-email/<id>/<hash>?...` link from the log and open it: you're taken to the page you wanted, with the "Your email is verified." message.
- `select email, email_verified_at from users` shows `email_verified_at` now has a value.

## Notes
- An expired or tampered link returns `403`. To redirect with a message instead, catch `InvalidSignature` / `InvalidVerificationLink` ([Verifying the email](../../../../docs/verification.md#verifying-the-email)). If you add a change-email page, set `email_verified_at: None` and resend the link ([Changing a user's email](../../../../docs/verification.md#changing-the-email)).
