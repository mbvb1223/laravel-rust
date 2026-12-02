# Optional: Social login (GitHub)

**Docs:** [social-login.md — Configuration](../../../../docs/social-login.md#configuration), [social-login.md — GitHub](../../../../docs/social-login.md#github), [social-login.md — Preparing your users table](../../../../docs/social-login.md#preparing-your-users-table), [social-login.md — Routing](../../../../docs/social-login.md#routing), [social-login.md — Logging the user in](../../../../docs/social-login.md#logging-the-user-in), [social-login.md — When the user cancels](../../../../docs/social-login.md#when-the-user-cancels)

## Goal
- A "Continue with GitHub" button on the login page: the first time it creates an account, and after that it logs back into that same account.

## What's new
| Laravel PHP (Socialite) | Laravel for Rust |
|---|---|
| `Socialite::driver('github')->redirect()` | `social::redirect(provider)` |
| `Socialite::driver('github')->user()` | `social::user(provider).await?` |
| `services.github.client_id` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` in `.env` |

- Look users up by `provider` + `provider_id` first, and **never** by email alone.
- Only link to an existing account through `profile.verified_email()` (an email GitHub has confirmed). Users who sign up through GitHub have no password, so `password` must be nullable.

## Steps
### 1. Create an OAuth App on GitHub
- GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. **Homepage URL:** `http://localhost:8686`, **Authorization callback URL:** `http://localhost:8686/auth/github/callback` (must match `APP_URL`)

`app/.env` (edit)
```ini
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

### 2. Migration for `users`
```bash
docker compose exec app laravel make:migration add_social_login_to_users_table
```
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("password").nullable().change();
            table.string("provider").nullable();
            table.string("provider_id").nullable();
            table.unique(["provider", "provider_id"]);
        })
        .await
}
```

### 3. The `User` model
`app/src/models/user.rs` (edit)
```rust
use laravel::auth::social::Provider;

pub struct User {
    // ...
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    // ...
    pub provider: Option<Provider>,
    pub provider_id: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
```

### 4. Handler
`app/src/http/handlers/social.rs` (new)
```rust
use laravel::auth::Auth;
use laravel::auth::social::{self, Provider};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::http::handlers::{posts, sessions};
use crate::models::User;

pub async fn redirect(Params(provider): Params<Provider>) -> laravel::Result<Redirect> {
    social::redirect(provider)
}

pub async fn callback(Params(provider): Params<Provider>, auth: Auth<User>) -> laravel::Result<Redirect> {
    let profile = match social::user(provider).await {
        Ok(profile) => profile,
        Err(social::Error::Denied) => return Ok(redirect!(sessions::create)),
        Err(error) => return Err(error.into()),
    };

    let Some(user) = find_or_create_user(&profile).await? else {
        return Ok(redirect!(sessions::create).with("status", "We couldn't confirm your email address."));
    };

    auth.login(&user).remember(true).await?;

    Ok(Redirect::intended(posts::index, ()))
}
```
- Copy the `find_or_create_user` function as-is from [Logging the user in](../../../../docs/social-login.md#logging-the-user-in): it looks up by provider ID, then links by verified email, and only then creates a new user.
- Add `pub mod social;` to `handlers/mod.rs`.

### 5. Routes and button
`app/src/routes/web.rs` (edit, inside the `RedirectIfAuthenticated` group)
```rust
route.get("/auth/{provider}/redirect", social::redirect);
route.get("/auth/{provider}/callback", social::callback);
```

`app/resources/js/pages/Auth/Login.tsx` (edit)
```tsx
<Link href="/auth/github/redirect">Continue with GitHub</Link>
```

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email, provider, provider_id from users'
```
- Log out, click "Continue with GitHub", then click Authorize on GitHub. You're back on `/posts`, logged in.
- The `users` table has a new row with `provider = github`. Logging in again doesn't add another row. Clicking Cancel on GitHub's page takes you back to `/login` instead of a 403 page.

## Notes
- If `GITHUB_CLIENT_ID`/`SECRET` is missing, `/auth/github/redirect` returns `404` and the log names the missing variable.
- `password` changes to `Option<PasswordHash>`. The docs don't say whether `UserFactory` (`password: "password"`) and `registrations::store` (lesson 21) still compile unchanged. If the compiler reports errors there, read the message and fix the types to match.
- Users who signed up through GitHub can't log in with the form until they set a password through [Password reset](quen-mat-khau.md).
