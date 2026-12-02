# Bài 16: Policy, xoá bài ✅

**Docs:** [authorization.md — Writing policies](../../../docs/authorization.md#writing-policies), [authorization.md — Checking abilities](../../../docs/authorization.md#checking-abilities), [models.md — Route model binding](../../../docs/models.md#route-model-binding), [models.md — Deleting models](../../../docs/models.md#deleting-models)
**Commit:** `e43ec09`

## Mục tiêu
- `DELETE /posts/{post}`: chỉ tác giả xoá được bài của mình, người khác nhận 403.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/models/post.rs` | `PostPolicy` với ability `delete`, đặt ngay dưới model |
| `app/src/models/mod.rs` | `pub use post::{Post, PostPolicy};` |
| `app/src/http/handlers/posts.rs` | handler `destroy` |
| `app/src/routes/web.rs` | `route.delete("/posts/{post}", posts::destroy)` trong nhóm `Authenticate` |
| `Posts/Index.tsx` | nút Delete, chỉ hiện khi `user.id === post.user_id` |

```rust
pub struct PostPolicy;

#[policy]
impl PostPolicy {
    pub fn delete(user: &User, post: &Post) -> bool {
        user.id == post.user_id
    }
}
```

```rust
pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    post.delete().await?;

    Ok(redirect!(index))
}
```

```tsx
<Link href={`/posts/${post.id}`} method="delete" as="button">
    Delete
</Link>
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `class PostPolicy { public function delete(User $u, Post $p) }` | `#[policy] impl PostPolicy { pub fn delete(user: &User, post: &Post) -> bool }` |
| `$this->authorize('delete', $post)` | `user.authorize(PostPolicy::delete, &post).await?` |
| `Gate::allows(...)` / `$user->can(...)` | `user.can(PostPolicy::delete, &post).await?` (trả `bool`) |
| `Post $post` (route model binding) | tham số `post: Post` |

- **Route model binding:** khai báo `post: Post` thì Laravel load bài theo `{post}` trong URL, không có thì trả 404. Tên param phải là snake_case của tên struct (`{post}` cho `Post`).
- **Truyền hàm, không truyền string:** `PostPolicy::delete` là một hàm thật, gõ sai thì không compile. Bên PHP là `'delete'`.
- **`authorize` trả lỗi khi bị từ chối:** `?` dừng handler và trả 403 "This action is unauthorized.".
- **`post.delete()` nhận `self` (move):** sau khi xoá, Rust không cho dùng biến `post` nữa.
- Quy ước của app: policy đặt cùng file với model (model, rồi policy, rồi factory) và re-export trong `mod.rs`.
- **Ẩn nút không phải là phân quyền:** nút Delete chỉ ẩn ở frontend. Thứ thật sự chặn request là `authorize` ở backend. Đã kiểm tra: đăng nhập bằng `khien` rồi xoá bài của Test User thì nhận 403.
- Muốn frontend biết quyền mà không phải tự so sánh `user_id`, có thể truyền kết quả `user.can(...)` qua props ([authorization.md — Sharing abilities with Inertia](../../../docs/authorization.md#sharing-abilities-with-inertia)).

## Lệnh hay dùng
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select p.id, p.title, u.name from posts p join users u on u.id = p.user_id'
```
