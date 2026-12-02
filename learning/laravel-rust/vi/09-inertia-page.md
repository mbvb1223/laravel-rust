# Bài 9: Trang React qua Inertia ✅

**Docs:** [inertia.md — Rendering pages](../../../docs/inertia.md#rendering-pages), [inertia.md — Props](../../../docs/inertia.md#props), [inertia.md — Shared data](../../../docs/inertia.md#shared-data)
**Commit:** `0bbc6e8`, `c5f023c`

## Mục tiêu
- `/hello/{name}` render trang React `Hello` thay vì trả về chuỗi text.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/http/handlers/hello.rs` | trả về `Page` |
| `app/resources/js/pages/Hello.tsx` (mới) | component nhận prop `name` |

```rust
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> Page {
    inertia::render("Hello", props! { name })
}
```

```tsx
interface Props {
    name: string;
}

export default function Hello({ name }: Props) {
    return <h1 className="text-2xl font-medium">Hello {name}</h1>;
}
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `Inertia::render('Hello', ['name' => $name])` | `inertia::render("Hello", props! { name })` |
| `HandleInertiaRequests::share()` | `impl inertia::Middleware for HandleInertiaRequests { async fn share … }` |

- `"Hello"` tương ứng với `resources/js/pages/Hello.tsx`, và `"Posts/Index"` tương ứng với `pages/Posts/Index.tsx`.
- `props! { name }` dùng luôn tên biến làm key. Muốn đặt key khác thì viết `key => value`. Key giữ nguyên chữ hoa chữ thường, không tự đổi sang camelCase.
- Trang không cần prop nào thì truyền `()`: `inertia::render("Posts/Create", ())`.
- Request có header `X-Inertia: true` thì server trả JSON (`component`, `props`, `url`) thay vì HTML. Gọi bằng `curl` kèm header này để xem server gửi gì.

## Lưu ý
- **Đụng tên với shared prop:** middleware Inertia gửi kèm `name` (tên app) cho mọi trang. Prop `name` của trang `Hello` đè lên nó. Nên đặt tên prop khác (ví dụ `greeting`) nếu sau này cần dùng tên app.
- **Lỗi "Element type is invalid … got: object":** Vite từng cache một bản rỗng của `Posts/Index.tsx`.
  - Nguyên nhân: file bị ghi đè bằng `cat > file` (xoá trống rồi mới ghi). Vite đọc đúng lúc file còn rỗng và bỏ lỡ lần ghi sau, do sự kiện đi qua bind mount từ macOS vào container.
  - Resolver trong `app.tsx` trả `module.default ?? module`. Module rỗng không có `default`, nên React nhận được một object.
  - Cách sửa: `touch` file đó hoặc `docker compose restart app`. Kiểm tra bằng:
    ```bash
    curl -s http://localhost:5173/resources/js/pages/Posts/Index.tsx | grep 'export default'
    ```

## Lệnh hay dùng
```bash
curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' http://localhost:8686/hello/Khien
docker compose exec app npm run types:check
```
