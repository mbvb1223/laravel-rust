# Tuỳ chọn: Feature flags

**Docs:** [feature-flags.md — The features table](../../../../docs/feature-flags.md#the-features-table), [feature-flags.md — Defining features](../../../../docs/feature-flags.md#defining-features), [feature-flags.md — Checking features](../../../../docs/feature-flags.md#checking-features), [feature-flags.md — Sharing features with pages](../../../../docs/feature-flags.md#sharing-features-with-pages), [feature-flags.md — Middleware](../../../../docs/feature-flags.md#middleware), [feature-flags.md — Purging features](../../../../docs/feature-flags.md#purging-features), [lottery.md](../../../../docs/lottery.md)

## Mục tiêu
- Bật thử tính năng "Beta banner" cho khoảng 50% user. Mỗi user luôn thấy cùng một kết quả ở mọi request.
- Bật hoặc tắt tính năng cho từng user mà không cần deploy lại.

## Kiến thức mới
| Laravel PHP (Pennant) | Laravel for Rust |
|---|---|
| `Feature::define('beta-banner', fn (User $u) => ...)` | `#[flag] pub fn beta_banner(user: &User) -> bool` |
| `Feature::for($user)->active('beta-banner')` | `user.features().active(features::beta_banner).await?` |
| `Feature::for($user)->all()` | `user.features().all().await?` |
| `EnsureFeaturesAreActive` middleware | `RequireFeature::new(features::beta_banner)` |

- Hàm flag chỉ chạy **một lần** cho mỗi user. Kết quả được lưu vào bảng `features`, các lần kiểm tra sau đọc từ bảng.
- `#[flag]` sinh ra một unit struct cùng tên với hàm, nên gõ sai tên flag thì không compile.
- Flag nhận `&User` thì guest luôn là inactive. Muốn guest cũng được tính thì nhận `Option<&User>`.

## Các bước
### 1. Bảng `features`
```bash
docker compose exec app laravel make:migration create_features_table
```
`app/database/migrations/<timestamp>_create_features_table.rs` (thay toàn bộ nội dung)
```rust
laravel::feature::table!();
```
```bash
docker compose exec app laravel migrate
```

### 2. Định nghĩa flag
`app/src/features.rs` (mới)
```rust
use laravel::feature::flag;
use laravel::lottery::Lottery;

use crate::models::User;

#[flag]
pub fn beta_banner(_user: &User) -> bool {
    Lottery::odds(1, 2).draw()
}
```

`app/src/lib.rs` (sửa)
```rust
pub mod features;
```

### 3. Gửi flag xuống mọi trang
`app/src/http/middleware/handle_inertia_requests.rs` (sửa)
```rust
async fn share(&self, request: &Request) -> laravel::Result<Props> {
    let user: Option<User> = request.user().await?;
    let features = user.features().all().await?;

    Ok(props! {
        name => laravel::config().app.name.clone(),
        "auth.user" => user,
        features,
        status => request.session().ok().and_then(|session| session.get::<String>("status")),
    })
}
```
- Tính `features` trước `props!`, vì `"auth.user" => user` lấy luôn quyền sở hữu `user`.

### 4. Hiện banner
`app/resources/js/pages/Posts/Index.tsx` (sửa)
```tsx
interface SharedProps {
    auth: { user: { id: number; name: string } | null };
    features: { beta_banner?: boolean };
    [key: string]: unknown;
}

// trong component, thay dòng lấy `user` cũ:
const { auth, features } = usePage<SharedProps>().props;
const user = auth.user;

// đầu <main>:
{features.beta_banner && <p className="rounded bg-yellow-100 p-2 text-sm">Bạn đang dùng bản beta.</p>}
```

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select name, scope, value from features'
docker compose exec app laravel feature:purge beta_banner
```
- Đăng nhập lần lượt bằng Test User và Khien rồi mở `/posts`. Mỗi người có hoặc không có banner, F5 bao nhiêu lần kết quả vẫn giữ nguyên.
- Bảng `features` có một dòng cho mỗi user đã được kiểm tra.
- Chạy `feature:purge` rồi F5: Laravel xoá giá trị đã lưu và quay lại xổ số.

## Lưu ý
- Ẩn banner ở frontend không bảo vệ được route nào. Muốn chặn hẳn một route thì gắn `.middleware(RequireFeature::new(features::beta_banner))` vào route đó. Flag inactive thì trả `400`.
- Đặt tên biến là `beta_banner` sẽ đụng với struct do `#[flag]` sinh ra. Luôn viết `features::beta_banner`.
- Muốn bật hoặc tắt thủ công cho một user (ví dụ trong một handler admin): `user.features().activate(features::beta_banner).await?` / `.deactivate(...)` ([Updating values](../../../../docs/feature-flags.md#updating-values)).
