# Bài 18: Trang chi tiết, sinh URL bằng `route!`

**Docs:** [models.md — Route model binding](../../../docs/models.md#route-model-binding), [model-relationships.md — Loading into models you already have](../../../docs/model-relationships.md#loading-into-models-you-already-have), [routing.md — Linking to routes](../../../docs/routing.md#routes-are-identified-by-their-handlers), [urls.md — URLs for routes](../../../docs/urls.md#urls-for-routes), [urls.md — Models and your own types](../../../docs/urls.md#models-and-your-own-types), [responses.md — Redirecting to routes](../../../docs/responses.md#redirecting-to-routes), [routing.md — Route parameters](../../../docs/routing.md#route-parameters)

## Mục tiêu
- `/posts/{id}` hiện một bài: tiêu đề, tác giả, nội dung, link chia sẻ. Trang này ai cũng xem được.
- Bấm vào tiêu đề ở `/posts` thì mở trang chi tiết. Tạo hoặc sửa bài xong thì được chuyển sang trang chi tiết của bài đó.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `route('posts.show', $post)` | `route!(show, &post)?` |
| `redirect()->route('posts.show', $post)` | `redirect!(show, &post)` |
| `$post->load('user')` | `post.load(Post::user).await?` |
| Route name `'posts.show'` (string) | Chính hàm handler `posts::show` |

- **Route được nhận diện bằng handler, không bằng tên.** `route!(show, &post)` trỏ tới hàm `show`. Nếu đổi URI trong `web.rs`, mọi link sinh ra tự đổi theo. Nếu xoá hoặc đổi tên handler, compiler báo lỗi ở mọi chỗ dùng nó, nên không bao giờ có link chết kiểu `Route [posts.show] not defined`.
- **`route!` trả `laravel::Result`** vì handler có thể chưa được đăng ký route. Trong handler chỉ cần `?`. `redirect!` thì trả thẳng `Redirect`.
- **URL tuyệt đối:** `route!` sinh URL đầy đủ scheme và host theo request đang chạy, ví dụ `http://localhost:8686/posts/7`. Khi chạy ngoài request (queue, console), nó dùng `APP_URL`.
- **Truyền model thay cho id:** `route!(show, &post)` tự lấy `post.id`, hoặc lấy `route_key` nếu bạn đã đổi key.
- **Đã có model thì dùng `load`:** route model binding chỉ load bản thân bài. Muốn có tác giả thì gọi `post.load(Post::user)`, vì quan hệ không bao giờ tự lazy load.

## Các bước

### 1. Handler `show` và redirect về trang chi tiết
`app/src/http/handlers/posts.rs` (sửa)
```rust
pub async fn show(mut post: Post) -> laravel::Result<Page> {
    post.load(Post::user).await?;

    let share_url = route!(show, &post)?;

    Ok(inertia::render("Posts/Show", props! { post, share_url }))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;

    Ok(redirect!(show, &post))
}

pub async fn update(mut post: Post, Valid(input): Valid<EditPost>) -> laravel::Result<Redirect> {
    update!(post { ..input }).await?;

    Ok(redirect!(show, &post))
}
```
- `create!` trả về bài vừa tạo (có `id`), nên `store` giữ lại vào biến `post` để redirect tới trang của nó.
- `destroy` vẫn `redirect!(index)` vì bài đã bị xoá, không còn trang chi tiết.

### 2. Route công khai
`app/src/routes/web.rs` (sửa, đặt **ngoài** nhóm `Authenticate`)
```rust
route.get("/posts", posts::index);
route.get("/posts/{post}", posts::show);
```
- `/posts/create` (trong nhóm `Authenticate`) không bị `/posts/{post}` bắt nhầm. Router so từng đoạn của URI, và đoạn cố định `create` luôn thắng tham số `{post}`, bất kể route nào đăng ký trước ([routing.md — Route parameters](../../../docs/routing.md#route-parameters)).
- Gõ `/posts/abc` sẽ nhận `404`, vì `abc` không parse được thành `i64` (khoá chính của `Post`).

### 3. Trang Show
`app/resources/js/pages/Posts/Show.tsx` (mới)
```tsx
import { Link, usePage } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string; user_id: number; user: { name: string } };
    share_url: string;
}

interface SharedProps {
    auth: { user: { id: number } | null };
    [key: string]: unknown;
}

export default function Show({ post, share_url }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <Link href="/posts" className="text-sm underline">
                ← All posts
            </Link>
            <h1 className="text-2xl font-medium">{post.title}</h1>
            <p className="text-sm text-[#706f6c]">by {post.user.name}</p>
            <p className="whitespace-pre-line">{post.body}</p>
            <p className="text-sm text-[#706f6c]">
                Share: <code>{share_url}</code>
            </p>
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
        </main>
    );
}
```

### 4. Tiêu đề ở trang danh sách thành link
`app/resources/js/pages/Posts/Index.tsx` (sửa)
```tsx
<h2 className="text-lg font-medium">
    <Link href={`/posts/${post.id}`} className="hover:underline">
        {post.title}
    </Link>
</h2>
```

## Kiểm tra
```bash
docker compose exec app laravel route:list --path=posts
# GET|HEAD  /posts/{post}  posts::show
```
- Mở `http://localhost:8686/posts` rồi bấm một tiêu đề. Trang chi tiết hiện `Share: http://localhost:8686/posts/<id>`.
- Đăng xuất rồi mở lại trang chi tiết: vẫn xem được, nhưng không còn nút Edit/Delete.
- Tạo một bài mới: sau khi Publish, bạn được chuyển thẳng sang trang của bài đó.
- Mở `http://localhost:8686/posts/99999`: trang lỗi `404`.

## Lưu ý
- Trong TSX, URL vẫn viết tay (`/posts/${post.id}`), vì docs không có helper sinh route cho frontend. Muốn chỉ có một nguồn URL duy nhất thì sinh bằng `route!` trong handler rồi truyền xuống làm prop, như `share_url` ở trên.
- `route!` có thể nhận tham số có tên: tham số nào không khớp với `{placeholder}` sẽ thành query string, ví dụ `route!(index, page = 2)?` cho ra `/posts?page=2` ([urls.md — Route parameters](../../../docs/urls.md#route-parameters)). Bài 20 sẽ dùng đến.
- Nếu cả `Index` lẫn `Show` đều cần biết user hiện tại, có thể đưa interface `SharedProps` ra một file dùng chung (ví dụ `resources/js/types.ts`). Docs không quy định chỗ đặt.
