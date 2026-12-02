# Bài 22: Session và flash message

**Docs:** [inertia.md — Flash data](../../../docs/inertia.md#flash-data), [session.md — Flash data](../../../docs/session.md#flash-data), [responses.md — Redirecting with flashed session data](../../../docs/responses.md#redirecting-with-flashed-session-data), [session.md — Interacting with the session](../../../docs/session.md#interacting-with-the-session)

## Mục tiêu
- Sau khi tạo, sửa hay xoá bài, trang tiếp theo hiện một dòng thông báo ("Đã tạo bài.").
- Thông báo chỉ hiện một lần: reload trang hoặc bấm Back thì không hiện lại.
- Có một layout chung `AppLayout` để hiện thông báo trên mọi trang posts.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `session()->flash('status', '…')` | `session.flash("status", "…")` (extractor `Session`) |
| `redirect()->back()->with('status', '…')` | `Redirect::back().with("status", "…")` |
| `->with('toast', '…')` rồi tự share `flash` trong `HandleInertiaRequests` | `inertia::flash("toast", "…")?` |
| `session('status')` trong Blade | `session.get::<String>("status")` |
| `usePage().props.flash.toast` | `usePage().flash.toast` (field riêng, không nằm trong props) |

- **Flash** là dữ liệu chỉ sống tới request kế tiếp, rồi Laravel tự xoá. Hợp cho kiểu thông báo "Đã lưu".
- Có 2 cách flash, và **với trang Inertia nên dùng `inertia::flash`**:
  - `Redirect::with` / `session.flash` ghi vào session. Trang Inertia chỉ đọc được nếu bạn tự share key đó thành prop. Middleware hiện tại đang share sẵn key `status` (`handle_inertia_requests.rs`).
  - `inertia::flash` đặt giá trị vào field `flash` của page, không nằm trong props. Bấm Back trên trình duyệt thì thông báo không hiện lại.
- `inertia::flash` trả về `Result`, nên phải có `?`.
- Frontend nhận giá trị flash với kiểu `unknown`, nên phải kiểm tra `typeof toast === 'string'` trước khi render.

## Các bước
### 1. Flash trong handler posts
`app/src/http/handlers/posts.rs` (sửa): thêm một dòng `inertia::flash(...)?;` ngay trước `Ok(redirect!(...))` của `store`, `update` và `destroy`. File này đã có `use laravel::inertia::{self, ...}` nên gọi được `inertia::flash` ngay.
```rust
pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;

    inertia::flash("toast", "Đã tạo bài.")?;

    Ok(redirect!(show, &post))
}
```
```rust
// trong update, trước Ok(redirect!(show, &post))
inertia::flash("toast", "Đã lưu thay đổi.")?;
```
```rust
pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    post.delete().await?;

    inertia::flash("toast", "Đã xoá bài.")?;

    Ok(redirect!(index))
}
```
- Giữ nguyên phần thân của `store`/`update` từ bài 17–18, chỉ thêm dòng `inertia::flash`.

### 2. Layout chung hiện thông báo
`app/resources/js/layouts/AppLayout.tsx` (mới)
```tsx
import { usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

export default function AppLayout({ children }: { children: ReactNode }) {
    const { toast } = usePage().flash;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {typeof toast === 'string' && (
                <div role="status" className="rounded bg-green-50 px-4 py-2 text-sm text-green-800">
                    {toast}
                </div>
            )}
            {children}
        </main>
    );
}
```
- Layout là component React bình thường bọc nội dung trang, giống `@extends('layouts.app')` bên Blade.

### 3. Dùng layout trong các trang posts
`app/resources/js/pages/Posts/Index.tsx` và `Posts/Show.tsx` (sửa): thay thẻ `<main className="mx-auto max-w-2xl ...">` ngoài cùng bằng `<AppLayout>`.
```tsx
import AppLayout from '../../layouts/AppLayout';

export default function Index({ posts }: Props) {
    // ...
    return (
        <AppLayout>
            {/* nội dung cũ bên trong <main> giữ nguyên */}
        </AppLayout>
    );
}
```
- Làm tương tự cho `Posts/Create.tsx` và `Posts/Edit.tsx` nếu muốn cả app có cùng khung.

### 4. (Đọc thêm) Cách flash qua session
Không cần làm, chỉ để thấy sự khác biệt:
```rust
use laravel::prelude::*;

pub async fn destroy(/* ... */) -> laravel::Result<Redirect> {
    // ...
    Ok(redirect!(index).with("status", "Đã xoá bài."))
}
```
- Giá trị này vào session key `status`. `HandleInertiaRequests::share` đọc key đó rồi gửi xuống thành prop `status`, trang đọc bằng `usePage().props.status`.
- Prop thì nằm trong lịch sử trình duyệt, nên bấm Back có thể thấy lại thông báo. Đó là lý do docs khuyên dùng `inertia::flash` cho trang Inertia.

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=posts
```
- Đăng nhập, tạo bài mới: trang chi tiết hiện "Đã tạo bài." trong khung xanh.
- Reload trang (F5): thông báo biến mất.
- Xoá bài: về `/posts` và hiện "Đã xoá bài.". Bấm Back rồi Forward: thông báo không hiện lại.
- DevTools → Network → chọn request Inertia (có header `X-Inertia`) → Response: JSON có field `flash: { "toast": "…" }` nằm ngoài `props`.

## Lưu ý
- Form submit lỗi validation thì không chạy tới `inertia::flash`, nên không có thông báo. Lỗi vẫn hiện qua `errors` như cũ.
- Muốn flash ngay trên trang đang render mà không qua redirect: `inertia::render(...).flash("toast", "...")`, xem [inertia.md — Flash data](../../../docs/inertia.md#flash-data).
- `session.now("status", ...)` chỉ flash cho request hiện tại. `session.reflash()` / `session.keep([...])` giữ flash thêm một request ([session.md — Flash data](../../../docs/session.md#flash-data)).
