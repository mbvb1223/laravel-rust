# Lesson 21: Registration, password hashing

**Docs:** [authentication.md — Logging in a user you already have](../../../docs/authentication.md#logging-in-a-user-you-already-have), [validation.md — Passwords](../../../docs/validation.md#passwords), [validation.md — Transforming input fields](../../../docs/validation.md#transforming-input-fields), [hashing.md — Password fields](../../../docs/hashing.md#password-fields), [hashing.md — Storing hashes](../../../docs/hashing.md#storing-hashes)

## Goal
- A `/register` page: name, email, password, password confirmation.
- After registering, the user is logged in automatically and lands on `/posts`.
- The password is hashed with bcrypt before it reaches the DB.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `RegisteredUserController` | module `registrations` (`create`, `store`) |
| `'email' => 'unique:users'` | `#[validate(unique(User::email))]` |
| `'password' => ['required', 'confirmed', Password::defaults()]` | `#[validate(required, password, confirmed)]` |
| `Hash::make($request->password)` | not needed: `create!` hashes a `Password` field for you |
| `Auth::login($user)` | `auth.login(&user).await?` |
| `Str::lower($email)` before saving | `#[transform(lowercase)]` |

- **`Password` instead of `String`:** debug output prints `Password([redacted])`, it isn't flashed back into the form on errors, and it fails validation if longer than 72 bytes (bcrypt's limit).
- **`PasswordHash` on the model:** the `password` column of `User` has type `PasswordHash`. Pass `&form.password` to `create!` and Laravel hashes it before writing to the DB.
- **`confirmed`:** compares against the `<name>_confirmation` field, here `password_confirmation`. You don't declare that field in the struct.
- **The `password` rule:** requires at least 8 characters by default. So Khien's `123456` password (created with SQL) would not pass the registration form.
- **Lowercase emails:** Postgres compares strings case-sensitively. Without `#[transform(lowercase)]`, `Khien@x.com` and `khien@x.com` become two accounts.

## Steps
### 1. Registration handler
`app/src/http/handlers/registrations.rs` (new)
```rust
use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page};
use laravel::model::create;
use laravel::prelude::*;

use crate::http::handlers::posts;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Registration {
    #[validate(required, max_length(255))]
    name: String,
    #[transform(lowercase)]
    #[validate(required, email, unique(User::email))]
    email: String,
    #[validate(required, password, confirmed)]
    password: Password,
}

pub async fn create() -> Page {
    inertia::render("Auth/Register", ())
}

pub async fn store(auth: Auth<User>, Valid(form): Valid<Registration>) -> laravel::Result<Redirect> {
    let user = create!(User {
        name: &form.name,
        email: &form.email,
        password: &form.password,
    })
    .await?;

    auth.login(&user).await?;

    Ok(redirect!(posts::index))
}
```
- The struct uses `#[laravel::input]` without `fills = User`, because each field is written out explicitly (`password` has to go through hashing). This is exactly how the docs do it.
- `#[validate(anyone)]`: guests can submit the form, since someone registering has no account yet.
- `Valid<…>` must be the handler's last argument.

### 2. Declare the module
`app/src/http/handlers/mod.rs` (edit)
```rust
pub mod hello;
pub mod posts;
pub mod registrations;
pub mod sessions;
pub mod welcome;
```

### 3. Routes in the guest group
`app/src/routes/web.rs` (edit)
```rust
use crate::http::handlers::{hello, posts, registrations, sessions, welcome};

// ...
    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.post("/login", sessions::store);
        route.get("/register", registrations::create);
        route.post("/register", registrations::store);
    });
```
- These sit in the `RedirectIfAuthenticated` group (the `guest` middleware in PHP): a logged-in user visiting `/register` is sent to the `home` page (`/posts`).

### 4. React page
`app/resources/js/pages/Auth/Register.tsx` (new)
```tsx
import { Form, Link } from '@inertiajs/react';

export default function Register() {
    return (
        <main className="mx-auto max-w-sm space-y-6 px-6 py-12 text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Đăng ký</h1>
            <Form action="/register" method="post" className="space-y-4">
                {({ errors, processing }) => (
                    <>
                        <div>
                            <input type="text" name="name" placeholder="Tên" className="w-full rounded border p-2" />
                            {errors.name && <p className="text-sm text-red-600">{errors.name}</p>}
                        </div>
                        <div>
                            <input type="email" name="email" placeholder="Email" className="w-full rounded border p-2" />
                            {errors.email && <p className="text-sm text-red-600">{errors.email}</p>}
                        </div>
                        <div>
                            <input
                                type="password"
                                name="password"
                                placeholder="Mật khẩu"
                                className="w-full rounded border p-2"
                            />
                            {errors.password && <p className="text-sm text-red-600">{errors.password}</p>}
                        </div>
                        <div>
                            <input
                                type="password"
                                name="password_confirmation"
                                placeholder="Nhập lại mật khẩu"
                                className="w-full rounded border p-2"
                            />
                        </div>
                        <button type="submit" disabled={processing} className="rounded bg-[#1b1b18] px-4 py-2 text-white">
                            Đăng ký
                        </button>
                    </>
                )}
            </Form>
            <Link href="/login" className="text-sm underline">
                Đã có tài khoản? Đăng nhập
            </Link>
        </main>
    );
}
```
- The `confirmed` error lands on `errors.password`, not on `password_confirmation`.

### 5. Link from the Login page
`app/resources/js/pages/Auth/Login.tsx` (edit): also import `Link` and add a link right after `</Form>`.
```tsx
import { Form, Link } from '@inertiajs/react';

// ...
            </Form>
            <Link href="/register" className="text-sm underline">
                Chưa có tài khoản? Đăng ký
            </Link>
```

## Check
```bash
docker compose exec app laravel route:list --path=register
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email, left(password, 7) as hash from users order by id'
```
- Open `http://localhost:8686/register`:
  - Submit with everything empty: an error appears under each field.
  - Enter `test@example.com`: says the email is already taken.
  - Password `123456`: says it needs at least 8 characters.
  - Two different passwords: error on the password field.
  - Everything valid: you land on `/posts`, and the top right shows "Log out <your name>".
- In `psql`, the `hash` column is a bcrypt string starting with `$2`, not the original password.
- While logged in, open `/register`: you're redirected to `/posts`.

## Notes
- Entering `Test@Example.com`: `#[transform(lowercase)]` lowercases it before `unique` runs, so it's still reported as taken.
- To change the password rules app-wide (e.g. require a digit), register a `PasswordRule` in `with_services` in `src/app.rs`; see [validation.md — Passwords](../../../docs/validation.md#passwords).
- Without `RedirectIfAuthenticated`, a logged-in user could create another account, and `auth.login` would switch the session to the new account.
