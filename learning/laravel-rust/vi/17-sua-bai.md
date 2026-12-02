# Bài 17: Sửa bài (`update!`, `PUT`)

**Docs:** [models.md — Updating models](../../../docs/models.md#updating-models), [authorization.md — Authorizing a form](../../../docs/authorization.md#authorizing-a-form), [authorization.md — Checking abilities](../../../docs/authorization.md#checking-abilities), [routing.md — Available router methods](../../../docs/routing.md#available-router-methods), [inertia.md — Forms](../../../docs/inertia.md#forms), [inertia.md — Redirects](../../../docs/inertia.md#redirects)

## Mục tiêu
- Tác giả bấm "Edit" trên `/posts`, sửa tiêu đề và nội dung, bấm Save thì bài được cập nhật.
- Người khác mở `/posts/{id}/edit` hoặc gửi `PUT /posts/{id}` sẽ bị chặn với lỗi `403`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `$post->update($request->validated())` | `update!(post { ..input }).await?` |
| `Route::put('/posts/{post}', ...)` | `route.put("/posts/{post}", posts::update)` |
| `PostPolicy::update(User $user, Post $post)` | `pub fn update(user: &User, post: &Post) -> bool` trong `#[policy]` |
| `FormRequest::authorize()` | `#[validate(authorize(PostPolicy::update, route("post")))]` |
| `$this->authorize('update', $post)` | `user.authorize(PostPolicy::update, &post).await?` |

- `update!` chỉ ghi những cột thực sự thay đổi, kèm `updated_at`. Nếu không có cột nào đổi thì Laravel bỏ qua câu query. Cần `mut post` vì sau khi `await`, `post` trong bộ nhớ được cập nhật theo giá trị mới.
- Có hai cách kiểm tra quyền, bài này dùng cả hai:
  - `edit` (GET): gọi `user.authorize(...)` trong handler, giống bài 16.
  - `update` (PUT): gắn `#[validate(authorize(...))]` lên struct input. `route("post")` lấy bài từ tham số `{post}` của URL để truyền cho policy. `Valid<EditPost>` kiểm tra quyền **trước khi** validate, nên người không có quyền nhận `403` chứ không nhận lỗi validation.
- Sau một request `PUT`, `PATCH` hoặc `DELETE`, Laravel tự đổi redirect `302` thành `303`, để trình duyệt chuyển sang `GET`.
- `Valid<T>` đọc body của request nên phải là tham số **cuối cùng** của handler.

## Các bước

### 1. Thêm ability `update` vào policy
`app/src/models/post.rs` (sửa)
```rust
#[policy]
impl PostPolicy {
    pub fn update(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }

    pub fn delete(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }
}
```
- Hai hàm đang giống hệt nhau. Nếu muốn gom lại, đặt hàm phụ `owns` trong một khối `impl PostPolicy` **khác**, không gắn `#[policy]`. Lý do: mọi hàm nằm trong khối `#[policy]` đều được coi là một ability ([authorization.md — Writing policies](../../../docs/authorization.md#writing-policies)).

### 2. Thêm `edit` và `update` vào handler
`app/src/http/handlers/posts.rs` (sửa)
```rust
use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::models::{Post, PostPolicy, User};

// NewPost giữ nguyên...

#[laravel::input(fills = Post)]
#[validate(authorize(PostPolicy::update, route("post")))]
pub struct EditPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

// index, create, store giữ nguyên...

pub async fn edit(user: Authenticated<User>, post: Post) -> laravel::Result<Page> {
    user.authorize(PostPolicy::update, &post).await?;

    Ok(inertia::render("Posts/Edit", props! { post }))
}

pub async fn update(mut post: Post, Valid(input): Valid<EditPost>) -> laravel::Result<Redirect> {
    update!(post { ..input }).await?;

    Ok(redirect!(index))
}

// destroy giữ nguyên...
```
- `EditPost` có cùng các field với `NewPost`, chỉ khác dòng `#[validate(...)]`. Phải tách thành hai struct vì quy tắc phân quyền khác nhau: tạo bài chỉ cần đăng nhập, còn sửa bài phải là tác giả.
- `fills = Post` giới hạn để `..input` chỉ ghi `title` và `body`. Người dùng gửi thêm `user_id` lên cũng bị bỏ qua.

### 3. Đăng ký route
`app/src/routes/web.rs` (sửa, trong nhóm `Authenticate`)
```rust
route.middleware(Authenticate).group(|route| {
    route.get("/posts/create", posts::create);
    route.post("/posts", posts::store);
    route.get("/posts/{post}/edit", posts::edit);
    route.put("/posts/{post}", posts::update);
    route.delete("/posts/{post}", posts::destroy);
    route.post("/logout", sessions::destroy);
});
```

### 4. Trang Edit
`app/resources/js/pages/Posts/Edit.tsx` (mới)
```tsx
import { Form } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string };
}

export default function Edit({ post }: Props) {
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Edit post</h1>
            <Form action={`/posts/${post.id}`} method="put" className="space-y-4">
                {({ errors, processing }) => (
                    <>
                        <div>
                            <input
                                type="text"
                                name="title"
                                defaultValue={post.title}
                                className="w-full rounded border p-2"
                            />
                            {errors.title && <p className="text-sm text-red-600">{errors.title}</p>}
                        </div>
                        <div>
                            <textarea name="body" defaultValue={post.body} className="w-full rounded border p-2" />
                            {errors.body && <p className="text-sm text-red-600">{errors.body}</p>}
                        </div>
                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-white"
                        >
                            Save
                        </button>
                    </>
                )}
            </Form>
        </main>
    );
}
```
- `method="put"` là prop của component `<Form>` trong Inertia (kiểu `Method` gồm `get | post | put | patch | delete`). Form HTML thường chỉ gửi được `GET`/`POST`, còn Inertia gửi thẳng một request `PUT`.
- Dùng `defaultValue` thay vì `value`, để input vẫn sửa được mà không cần state React.

### 5. Thêm link Edit trên trang danh sách
`app/resources/js/pages/Posts/Index.tsx` (sửa, thay khối nút Delete)
```tsx
{user?.id === post.user_id && (
    <div className="flex gap-4 text-sm">
        <Link href={`/posts/${post.id}/edit`} className="underline">
            Edit
        </Link>
        <Link href={`/posts/${post.id}`} method="delete" as="button" className="text-red-600 underline">
            Delete
        </Link>
    </div>
)}
```

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=posts
# GET|HEAD  /posts/{post}/edit  posts::edit
# PUT       /posts/{post}       posts::update
```
- Đăng nhập `khien@example.com` / `123456`, mở `http://localhost:8686/posts`, bấm "Edit" ở một bài của Khien, sửa rồi bấm Save. Trang quay về `/posts` với nội dung mới.
- Xoá trắng tiêu đề rồi Save: lỗi hiện ngay dưới ô title, nội dung bạn đang gõ vẫn giữ nguyên.
- Vẫn đăng nhập bằng Khien, mở `http://localhost:8686/posts/1/edit` (bài của Test User): sẽ thấy trang lỗi `403`.
- Xem `updated_at` đã đổi:
  ```bash
  docker compose exec postgres psql -U postgres -d laravel -c 'select id, title, updated_at from posts order by id'
  ```

## Lưu ý
- Ẩn nút Edit chỉ để giao diện gọn. Thứ thực sự bảo vệ bài là `authorize` trong `edit` và `#[validate(authorize(...))]` trong `update`.
- Khi app có đủ 7 action CRUD, `resource!(posts)` đăng ký tất cả route trong một dòng ([routing.md — Resource routes](../../../docs/routing.md#resource-routes)). App này vẫn viết route tay vì `index`/`show` công khai, còn các action khác nằm trong nhóm `Authenticate`.
- Nếu muốn form chỉ gửi những field đã thay đổi (kiểu `PATCH`), xem `Sometimes<T>` ở [models.md — Updating only the fields a request sends](../../../docs/models.md#updating-only-the-fields-a-request-sends).
