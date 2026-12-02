# Tuỳ chọn: Social login (GitHub)

**Docs:** [social-login.md — Configuration](../../../../docs/social-login.md#configuration), [social-login.md — GitHub](../../../../docs/social-login.md#github), [social-login.md — Preparing your users table](../../../../docs/social-login.md#preparing-your-users-table), [social-login.md — Routing](../../../../docs/social-login.md#routing), [social-login.md — Logging the user in](../../../../docs/social-login.md#logging-the-user-in), [social-login.md — When the user cancels](../../../../docs/social-login.md#when-the-user-cancels)

## Mục tiêu
- Nút "Continue with GitHub" ở trang login: lần đầu tạo tài khoản, các lần sau đăng nhập lại đúng tài khoản đó.

## Kiến thức mới
| Laravel PHP (Socialite) | Laravel for Rust |
|---|---|
| `Socialite::driver('github')->redirect()` | `social::redirect(provider)` |
| `Socialite::driver('github')->user()` | `social::user(provider).await?` |
| `services.github.client_id` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` trong `.env` |

- Tìm user theo `provider` + `provider_id` trước, **không bao giờ** tìm chỉ bằng email.
- Chỉ liên kết với tài khoản có sẵn qua `profile.verified_email()` (email GitHub đã xác nhận). User đăng ký qua GitHub không có mật khẩu, nên `password` phải cho phép null.

## Các bước
### 1. Tạo OAuth App trên GitHub
- GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. **Homepage URL:** `http://localhost:8686`, **Authorization callback URL:** `http://localhost:8686/auth/github/callback` (khớp với `APP_URL`)

`app/.env` (sửa)
```ini
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

### 2. Migration cho `users`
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

### 3. Model `User`
`app/src/models/user.rs` (sửa)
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
`app/src/http/handlers/social.rs` (mới)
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
- Chép nguyên hàm `find_or_create_user` từ [Logging the user in](../../../../docs/social-login.md#logging-the-user-in): tìm theo provider ID, rồi liên kết theo email đã xác minh, cuối cùng mới tạo user mới.
- Thêm `pub mod social;` vào `handlers/mod.rs`.

### 5. Route và nút
`app/src/routes/web.rs` (sửa, trong group `RedirectIfAuthenticated`)
```rust
route.get("/auth/{provider}/redirect", social::redirect);
route.get("/auth/{provider}/callback", social::callback);
```

`app/resources/js/pages/Auth/Login.tsx` (sửa)
```tsx
<Link href="/auth/github/redirect">Continue with GitHub</Link>
```

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email, provider, provider_id from users'
```
- Đăng xuất, bấm "Continue with GitHub", rồi bấm Authorize trên GitHub. Bạn quay về `/posts` và đã đăng nhập.
- Bảng `users` có thêm một dòng `provider = github`. Đăng nhập lại không sinh thêm dòng mới. Bấm Cancel trên trang của GitHub: quay về `/login` chứ không thấy trang 403.

## Lưu ý
- Thiếu `GITHUB_CLIENT_ID`/`SECRET` thì `/auth/github/redirect` trả `404`, log ghi tên biến thiếu.
- `password` đổi sang `Option<PasswordHash>`. Docs chưa nói rõ `UserFactory` (`password: "password"`) và `registrations::store` (bài 21) có còn compile nguyên như cũ không. Nếu compiler báo lỗi ở hai chỗ đó thì đọc thông báo và sửa kiểu cho khớp.
- User đăng ký qua GitHub không đăng nhập bằng form được, cho tới khi họ đặt mật khẩu qua [Quên mật khẩu](quen-mat-khau.md).
