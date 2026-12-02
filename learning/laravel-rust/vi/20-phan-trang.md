# Bài 20: Phân trang

**Docs:** [pagination.md — Paginating models](../../../docs/pagination.md#paginating-models), [pagination.md — Customizing pagination URLs](../../../docs/pagination.md#customizing-pagination-urls), [pagination.md — Converting results to JSON](../../../docs/pagination.md#converting-results-to-json), [pagination.md — Rendering links with Inertia](../../../docs/pagination.md#rendering-links-with-inertia), [pagination.md — Paginator methods](../../../docs/pagination.md#paginator-methods), [models.md — Paginating results](../../../docs/models.md#paginating-results)

## Mục tiêu
- `/posts` mỗi trang hiện 10 bài, cuối trang có link `« Previous 1 2 3 Next »`.
- Đang tìm `?search=post` mà sang trang 2 thì từ khoá vẫn còn: `/posts?search=post&page=2`.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `Post::latest()->paginate(10)` | `Post::query().latest(Post::created_at).paginate(10).await?` |
| `->withQueryString()` | `.with_query_string()` |
| `->appends($request->only('search'))` | `.appends(&filters)` |
| `$posts->links()` | Duyệt mảng `posts.links` trong React |
| `simplePaginate(10)` | `simple_paginate(10)` |

- `paginate(n)` tự đọc tham số `page` trên URL, tính `limit`/`offset`, và chạy thêm một query `count` để biết tổng số trang.
- Kết quả là `Paginator<Post>`, không còn là `Vec<Post>`. Khi chuyển thành JSON, danh sách bài nằm trong `data`, kèm `links`, `total`, `current_page`, `last_page`, `next_page_url`, …
- **Thứ tự phải ổn định:** nếu nhiều bài có cùng `created_at`, Postgres có thể trả về theo thứ tự khác nhau ở mỗi lần query, khiến một bài xuất hiện ở cả trang 1 lẫn trang 2. Vì vậy cần thêm một cột duy nhất làm tie-breaker: `.order_by(Post::id.desc())`.
- Mặc định link trang chỉ giữ `page`, các query param khác bị mất. `appends(&filters)` thêm lại những field `Some` của struct bộ lọc (vì vậy bài 19 đã cho `PostFilters` `derive(Serialize)`).
- `with(...)` vẫn eager load như với `get()`: 10 bài trong trang tốn đúng một query để lấy tác giả.

## Các bước

### 1. Tạo dữ liệu để có nhiều trang
Hiện mới có vài bài. Chèn thêm 25 bài cùng một `created_at`, để thấy luôn vì sao cần tie-breaker:
```bash
docker compose exec postgres psql -U postgres -d laravel -c "
insert into posts (user_id, title, body, created_at, updated_at)
select 1, 'Post ' || n, 'Body of post ' || n, now(), now() from generate_series(1, 25) n"
```
- Bài 25 sẽ làm việc này đúng cách bằng factory và seeder.

### 2. Phân trang trong handler
`app/src/http/handlers/posts.rs` (sửa `index`)
```rust
#[laravel::auth::page(home)]
pub async fn index(Query(filters): Query<PostFilters>) -> laravel::Result<Page> {
    let posts = Post::query()
        .filter(
            filters
                .search
                .as_ref()
                .map(|term| Post::title.contains(term) | Post::body.contains(term)),
        )
        .latest(Post::created_at)
        .order_by(Post::id.desc())
        .with(Post::user)
        .paginate(10)
        .await?
        .appends(&filters);

    Ok(inertia::render("Posts/Index", props! { posts, filters }))
}
```
- `appends` nhận cả struct, và tự bỏ field `None`. Nên khi không tìm kiếm, link chỉ là `/posts?page=2`, không có `search=` rỗng.

### 3. Hiện danh sách và link trang
`app/resources/js/pages/Posts/Index.tsx` (sửa)
```tsx
interface PaginationLink {
    url: string | null;
    label: string;
    active: boolean;
}

interface Paginator<T> {
    data: T[];
    links: PaginationLink[];
    total: number;
}

interface Props {
    posts: Paginator<Post>;
    filters: { search: string | null };
}

export default function Index({ posts, filters }: Props) {
    // ...
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {/* header, ô tìm kiếm giữ nguyên... */}
            <p className="text-sm text-[#706f6c]">{posts.total} posts</p>
            {posts.data.length === 0 && <p className="text-[#706f6c]">No posts found.</p>}
            {posts.data.map((post) => (
                <article key={post.id}>{/* giữ nguyên... */}</article>
            ))}
            <nav className="flex flex-wrap gap-2 text-sm">
                {posts.links.map((link, index) =>
                    link.url ? (
                        <Link
                            key={index}
                            href={link.url}
                            preserveScroll
                            className={link.active ? 'font-bold' : 'underline'}
                            dangerouslySetInnerHTML={{ __html: link.label }}
                        />
                    ) : (
                        <span
                            key={index}
                            className="text-[#706f6c]"
                            dangerouslySetInnerHTML={{ __html: link.label }}
                        />
                    ),
                )}
            </nav>
        </main>
    );
}
```
- `posts.map(...)` cũ phải đổi thành `posts.data.map(...)`, và `posts.length` thành `posts.data.length`.
- Label "Previous"/"Next" chứa HTML entity (`&laquo;`), nên phải render bằng `dangerouslySetInnerHTML`. Đây là cách docs hướng dẫn, và an toàn vì label do server tạo ra, không phải input của người dùng.
- `link.url` là `null` ở các ô `...`, và ở Previous/Next khi đang ở trang đầu/cuối.

## Kiểm tra
- Mở `http://localhost:8686/posts`: thấy 10 bài, dòng "31 posts" (con số tuỳ dữ liệu của bạn), và link trang ở cuối.
- Bấm sang trang 2, 3: không bài nào lặp lại giữa các trang.
- Thử bỏ dòng `.order_by(Post::id.desc())`, reload trang 1 và trang 2 vài lần: có thể thấy cùng một "Post N" ở cả hai trang. Sau đó thêm dòng đó lại.
- Tìm `post`, rồi bấm trang 2: URL là `/posts?search=post&page=2`.
- Xem JSON mà React nhận được:
  ```bash
  curl -s -H 'X-Inertia: true' -H 'X-Requested-With: XMLHttpRequest' 'http://localhost:8686/posts?page=2' \
    | python3 -c 'import sys, json; p = json.load(sys.stdin)["props"]["posts"]; print(p["current_page"], p["last_page"], p["total"], p["next_page_url"])'
  ```

## Lưu ý
- Khi có thêm trang khác cần phân trang, tách khối `<nav>` thành component dùng chung, ví dụ `resources/js/components/Pagination.tsx`, như docs gợi ý.
- `simple_paginate` bỏ query `count`, chỉ có Previous/Next. `cursor_paginate` hợp với bảng rất lớn hoặc infinite scroll ([pagination.md — Infinite scroll](../../../docs/pagination.md#infinite-scroll)).
- Muốn ít số trang hiện quanh trang hiện tại hơn thì gọi `.on_each_side(1)` sau `paginate`.
- Dọn dữ liệu thử ở bước 1 khi không cần nữa:
  ```bash
  docker compose exec postgres psql -U postgres -d laravel -c "delete from posts where title like 'Post %'"
  ```
