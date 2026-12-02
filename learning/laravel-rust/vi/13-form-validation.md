# Bài 13: Form tạo bài và validation ✅

**Docs:** [validation.md — Typed input](../../../docs/validation.md#typed-input), [validation.md — Saving the input to a model](../../../docs/validation.md#saving-the-input-to-a-model), [inertia.md — Forms](../../../docs/inertia.md#forms), [responses.md — Redirecting to routes](../../../docs/responses.md#redirecting-to-routes)
**Commit:** `ab2ecd0`

## Mục tiêu
- Form `/posts/create` gửi `POST /posts`, validate, lưu bài, rồi quay về `/posts`.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/http/handlers/posts.rs` | struct `NewPost`, handler `create` và `store` |
| `app/src/routes/web.rs` | `GET /posts/create`, `POST /posts` |
| `app/resources/js/pages/Posts/Create.tsx` (mới) | `<Form>` của Inertia |
| `app/resources/js/pages/Posts/Index.tsx` | link "New post" |

```rust
#[laravel::input(fills = Post)]
#[validate(anyone)]   // bài 14 đổi thành authenticated
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

pub async fn create() -> Page {
    inertia::render("Posts/Create", ())
}

pub async fn store(Valid(input): Valid<NewPost>) -> laravel::Result<Redirect> {
    create!(Post { ..input }).await?;

    Ok(redirect!(index))
}
```

```tsx
<Form action="/posts" method="post">
    {({ errors, processing }) => (
        <>
            <input type="text" name="title" />
            {errors.title && <p>{errors.title}</p>}
            <button type="submit" disabled={processing}>Publish</button>
        </>
    )}
</Form>
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `StorePostRequest` + `rules()` | `#[laravel::input]` struct + `#[validate(...)]` trên từng field |
| `authorize()` của FormRequest | `#[validate(anyone \| authenticated)]`, bắt buộc phải khai báo |
| `$request->validated()` | `Valid(input)` |
| `$fillable` | `fills = Post` |
| `redirect()->route('posts.index')` | `redirect!(index)` |

- **`Valid<T>` chạy trước handler:** input sai thì Laravel tự redirect về trang trước kèm `errors`. `store` không chạy và không cần viết `if`.
- **`fills = Post` chặn mass assignment:** `create!(Post { ..input })` chỉ ghi các field khai báo trong `NewPost`. Field lạ người dùng gửi lên bị bỏ qua.
- Không cần rule kiểu `string` hay `integer`, vì kiểu của field Rust đã đảm bảo điều đó.
- `Valid<T>` đọc body request, nên phải là tham số cuối cùng của handler.
- Không dùng `Form<T>` hay `Json<T>` của Axum: chúng bỏ qua phần xử lý lỗi của Laravel.
- `<Form>` của Inertia gửi request mà không reload trang, và tự điền `errors` vào render prop.

## Lệnh hay dùng
```bash
docker compose exec app laravel route:list
docker compose exec postgres psql -U postgres -d laravel -c 'select id, title from posts'
```
