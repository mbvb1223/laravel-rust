# Bài 19: Query builder: tìm kiếm, sắp xếp

**Docs:** [requests.md — Query string input](../../../docs/requests.md#query-string-input), [models.md — Retrieving models](../../../docs/models.md#retrieving-models), [models.md — Filtering with typed columns](../../../docs/models.md#filtering-with-typed-columns), [models.md — Ordering results](../../../docs/models.md#ordering-results), [queries.md — Combining conditions](../../../docs/queries.md#combining-conditions), [queries.md — Conditional clauses](../../../docs/queries.md#conditional-clauses)

## Mục tiêu
- `/posts` có ô tìm kiếm. Gõ `rust` thì chỉ hiện những bài có chữ "rust" trong tiêu đề hoặc nội dung, không phân biệt hoa thường.
- Danh sách sắp xếp bài mới nhất lên đầu.
- URL giữ từ khoá (`/posts?search=rust`), nên reload hoặc gửi link cho người khác vẫn ra đúng kết quả.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `$request->query('search')` | `Query(filters): Query<PostFilters>` |
| `Post::where('title', 'like', "%{$term}%")` | `Post::title.contains(term)` |
| `->where(...)->orWhere(...)` | `Post::title.contains(term) \| Post::body.contains(term)` |
| `->when($term, fn ($q) => ...)` | `.filter(Option<Condition>)`: `None` thì bỏ qua |
| `->latest()` | `.latest(Post::created_at)` |

- **`#[laravel::query]` + `Query<T>`:** đọc **chỉ** query string, không đọc body. Đây là chế độ "dễ tính": field `Option<T>` mà rỗng hoặc sai kiểu thì thành `None`, trang không lỗi. Khác với `Valid<T>`, vốn là chế độ nghiêm, sai là redirect kèm lỗi.
- **Cột có kiểu (typed column):** `#[model]` sinh ra hằng `Post::title`, `Post::body`, `Post::created_at`, … So sánh sai kiểu (ví dụ `Post::user_id.eq("abc")`) sẽ không compile.
- **`contains` tự escape `%` và `_`** trong input của người dùng, nên an toàn cho ô tìm kiếm. Còn `like(pattern)` coi `%` là ký tự đại diện. Trên Postgres, cả hai đều được chuyển thành `ilike` (không phân biệt hoa thường).
- **Ghép điều kiện:** `&` là AND, `|` là OR, `!` là NOT. Mỗi lần gọi `.filter(...)` được bọc ngoặc riêng, nên một `|` không thể vượt qua điều kiện của `filter` khác.
- **`filter` nhận `Option`:** `filter(None)` không thêm điều kiện nào. Nhờ vậy không cần `if`.

## Các bước

### 1. Struct bộ lọc và handler `index`
`app/src/http/handlers/posts.rs` (sửa)
```rust
use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Post, PostPolicy, User};

#[laravel::query]
#[derive(Serialize)]
pub struct PostFilters {
    #[validate(max_length(100))]
    search: Option<String>,
}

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
        .with(Post::user)
        .get()
        .await?;

    Ok(inertia::render("Posts/Index", props! { posts, filters }))
}
```
- `#[derive(Serialize)]` để gửi `filters` xuống React, giúp ô tìm kiếm hiện lại từ khoá đang tìm. `Serialize` không nằm trong prelude nên phải `use serde::Serialize;` (crate `serde` đã có trong `Cargo.toml`).
- `max_length(100)`: nếu ai gửi từ khoá quá dài, field đó thành `None`, tức là hiện tất cả bài, chứ trang không lỗi.
- `Query<T>` không đọc body, nên đứng ở vị trí nào trong danh sách tham số cũng được.

### 2. Ô tìm kiếm
`app/resources/js/pages/Posts/Index.tsx` (sửa)
```tsx
import { Form, Link, usePage } from '@inertiajs/react';

interface Props {
    posts: Post[];
    filters: { search: string | null };
}

export default function Index({ posts, filters }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            {/* header giữ nguyên... */}
            <Form action="/posts" method="get" className="flex gap-2">
                <input
                    type="search"
                    name="search"
                    defaultValue={filters.search ?? ''}
                    placeholder="Search posts"
                    className="w-full rounded border p-2"
                />
                <button type="submit" className="rounded border px-4">
                    Search
                </button>
            </Form>
            {posts.length === 0 && <p className="text-[#706f6c]">No posts found.</p>}
            {/* posts.map giữ nguyên... */}
        </main>
    );
}
```
- Với `method="get"`, Inertia ghép dữ liệu form vào query string (`/posts?search=rust`) thay vì gửi body.
- Ô rỗng gửi `?search=`. `#[laravel::query]` coi chuỗi rỗng là `None`, nên lại hiện tất cả bài.

## Kiểm tra
- Mở `http://localhost:8686/posts?search=rust`: chỉ còn những bài có "rust"/"Rust" trong tiêu đề hoặc nội dung.
- Mở `http://localhost:8686/posts?search=%25` (ký tự `%`): không trả về mọi bài, vì `contains` đã escape `%`.
- Tạo một bài mới: nó nằm trên cùng danh sách.

## Lưu ý
- Muốn xem câu SQL mà builder sinh ra, docs có `to_sql()` (không chạy query) và query listeners ([queries.md — Debugging](../../../docs/queries.md#debugging), [database.md — Query diagnostics](../../../docs/database.md#query-diagnostics)). Trên Postgres, `contains` sinh ra `ilike '%rust%'`.
- `like`/`contains` trên cột lớn sẽ chậm, và không xếp hạng được độ liên quan. Khi cần tìm kiếm thật sự, xem `db::search` ([queries.md — Full-text search](../../../docs/queries.md#full-text-search)) hoặc bài tuỳ chọn [Full-text search](tuy-chon/search.md).
- Muốn tách phần lọc ra cho nhiều chỗ dùng chung thì xem Scopes ([models.md — Scopes](../../../docs/models.md#scopes)).
- Bài 20 sẽ phân trang danh sách này, và phải giữ `search` trong link trang 2, 3, …
