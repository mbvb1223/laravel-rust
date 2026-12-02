# Bài 21: Đăng ký tài khoản, hash password

**Docs:** [authentication.md — Logging in a user you already have](../../../docs/authentication.md#logging-in-a-user-you-already-have), [validation.md — Passwords](../../../docs/validation.md#passwords), [validation.md — Transforming input fields](../../../docs/validation.md#transforming-input-fields), [hashing.md — Password fields](../../../docs/hashing.md#password-fields), [hashing.md — Storing hashes](../../../docs/hashing.md#storing-hashes)

## Mục tiêu
- Có trang `/register`: nhập tên, email, mật khẩu, xác nhận mật khẩu.
- Đăng ký xong thì tự đăng nhập luôn và về `/posts`.
- Mật khẩu được hash bằng bcrypt trước khi lưu vào DB.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `RegisteredUserController` | module `registrations` (`create`, `store`) |
| `'email' => 'unique:users'` | `#[validate(unique(User::email))]` |
| `'password' => ['required', 'confirmed', Password::defaults()]` | `#[validate(required, password, confirmed)]` |
| `Hash::make($request->password)` | không cần gọi: `create!` tự hash field `Password` |
| `Auth::login($user)` | `auth.login(&user).await?` |
| `Str::lower($email)` trước khi lưu | `#[transform(lowercase)]` |

- **`Password` thay cho `String`:** debug in ra `Password([redacted])`, không bị flash lại vào form khi lỗi, và báo lỗi nếu dài quá 72 byte (giới hạn của bcrypt).
- **`PasswordHash` trên model:** cột `password` của `User` có kiểu `PasswordHash`. Truyền `&form.password` vào `create!` thì Laravel hash rồi mới ghi xuống DB.
- **`confirmed`:** so với field `<tên>_confirmation`, ở đây là `password_confirmation`. Field này không cần khai báo trong struct.
- **Rule `password`:** mặc định tối thiểu 8 ký tự. Vì vậy mật khẩu `123456` của user Khien (tạo bằng SQL) sẽ không qua được form đăng ký.
- **Email phải lowercase:** Postgres so sánh chuỗi phân biệt hoa thường. Thiếu `#[transform(lowercase)]` thì `Khien@x.com` và `khien@x.com` thành 2 tài khoản.

## Các bước
### 1. Handler đăng ký
`app/src/http/handlers/registrations.rs` (mới)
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
- Struct dùng `#[laravel::input]` không có `fills = User`, vì cần ghi từng field ra (`password` phải đi qua bước hash). Đây đúng là cách docs làm.
- `#[validate(anyone)]`: guest gửi được form, vì người đăng ký chưa có tài khoản.
- `Valid<…>` phải là tham số cuối cùng của handler.

### 2. Khai báo module
`app/src/http/handlers/mod.rs` (sửa)
```rust
pub mod hello;
pub mod posts;
pub mod registrations;
pub mod sessions;
pub mod welcome;
```

### 3. Route trong nhóm guest
`app/src/routes/web.rs` (sửa)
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
- Nằm trong nhóm `RedirectIfAuthenticated` (tức middleware `guest` bên PHP): user đã đăng nhập mà vào `/register` sẽ bị đẩy về trang `home` (`/posts`).

### 4. Trang React
`app/resources/js/pages/Auth/Register.tsx` (mới)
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
- Lỗi của `confirmed` nằm ở `errors.password`, không nằm ở `password_confirmation`.

### 5. Link từ trang Login
`app/resources/js/pages/Auth/Login.tsx` (sửa): import thêm `Link` và thêm link ngay sau `</Form>`.
```tsx
import { Form, Link } from '@inertiajs/react';

// ...
            </Form>
            <Link href="/register" className="text-sm underline">
                Chưa có tài khoản? Đăng ký
            </Link>
```

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=register
docker compose exec postgres psql -U postgres -d laravel -c 'select id, name, email, left(password, 7) as hash from users order by id'
```
- Mở `http://localhost:8686/register`:
  - Bấm Đăng ký khi để trống: lỗi hiện dưới từng ô.
  - Nhập `test@example.com`: báo email đã tồn tại.
  - Mật khẩu `123456`: báo cần ít nhất 8 ký tự.
  - Hai ô mật khẩu khác nhau: báo lỗi ở ô mật khẩu.
  - Nhập đúng hết: về `/posts`, góc phải hiện "Log out <tên bạn>".
- Trong `psql`, cột `hash` là chuỗi bcrypt bắt đầu bằng `$2`, không phải mật khẩu gốc.
- Đang đăng nhập mà mở `/register`: bị chuyển về `/posts`.

## Lưu ý
- Nhập `Test@Example.com`: `#[transform(lowercase)]` đổi về chữ thường trước khi chạy `unique`, nên vẫn báo trùng.
- Muốn đổi luật mật khẩu cho cả app (ví dụ bắt có số): đăng ký `PasswordRule` trong `with_services` ở `src/app.rs`, xem [validation.md — Passwords](../../../docs/validation.md#passwords).
- Không có `RedirectIfAuthenticated` thì user đang đăng nhập vẫn tạo thêm được tài khoản, và `auth.login` sẽ đổi phiên sang tài khoản mới.
