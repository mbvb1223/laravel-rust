# Bài 27: Upload ảnh bìa

**Docs:** [requests.md — Files](../../../docs/requests.md#files), [validation.md — Files](../../../docs/validation.md#files), [filesystem.md — Configuration](../../../docs/filesystem.md#configuration), [filesystem.md — The public disk](../../../docs/filesystem.md#the-public-disk), [filesystem.md — File uploads](../../../docs/filesystem.md#file-uploads), [filesystem.md — File URLs](../../../docs/filesystem.md#file-urls), [filesystem.md — Deleting files](../../../docs/filesystem.md#deleting-files), [models.md — Fill structs](../../../docs/models.md#fill-structs), [schema.md — Changing tables](../../../docs/schema.md#changing-tables)

## Mục tiêu
- Form tạo/sửa bài có ô chọn ảnh bìa (không bắt buộc), chỉ nhận ảnh ≤ 2 MB
- Ảnh lưu trên disk `public`, đường dẫn lưu ở cột `posts.cover_path`
- Trang chi tiết hiện ảnh; đổi ảnh hoặc xoá bài thì file cũ bị xoá

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `$request->file('cover')` | field `cover: Option<UploadedFile>` trong struct `#[laravel::input]` |
| `'cover' => 'nullable\|image\|max:2048'` | `#[validate(image, max_kilobytes(2048))]` trên `Option<UploadedFile>` |
| `$file->store('covers', 'public')` | `cover.store("covers").disk("public").await?` |
| `Storage::disk('public')->url($path)` | `storage::disk("public")?.url(path).await?` |
| `Storage::disk('public')->delete($path)` | `storage::disk("public")?.delete(path).await?` |
| `php artisan storage:link` | không cần: disk `public` được serve sẵn ở `/storage` |
| `$fillable` loại trừ field | `#[fill(skip)]` trên field không phải cột |

- **3 disk có sẵn:** `local` (`storage/app/private`, mặc định, không public), `public` (`storage/app/public`, tải được qua `/storage/...`), `s3`.
- **`image` kiểm tra nội dung file**, không tin tên file: file `.txt` đổi tên thành `.png` vẫn bị từ chối; SVG cũng bị từ chối vì có thể chứa script.
- **`store("covers")` tự đặt tên ngẫu nhiên** kèm đuôi suy ra từ nội dung. Đừng bao giờ dùng `client_name()` làm đường dẫn — người dùng kiểm soát giá trị đó.
- **`#[fill(skip)]`:** field `cover` không phải cột của `posts`, nên phải loại khỏi `create!`/`update!`; ta tự xử lý rồi ghi `cover_path`.
- **Giới hạn kích thước:** mặc định một form upload tối đa 16 MB và 20 file (quá thì `413` trước khi vào handler). `max_kilobytes` của ta nhỏ hơn nên không cần chỉnh.

## Các bước
### 1. Migration thêm cột
```bash
docker compose exec app laravel make:migration add_cover_path_to_posts_table
```
`app/database/migrations/<timestamp>_add_cover_path_to_posts_table.rs` (sửa file vừa sinh):
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.string("cover_path").nullable();
        })
        .await
}
```
- Cột nullable nên thêm thẳng được vào bảng đã có dữ liệu, không cần backfill như bài 15.

### 2. Model
`app/src/models/post.rs` (sửa) — thêm field sau `body`:
```rust
pub cover_path: Option<String>,
```
- `PostFactory` (bài 25) không cần sửa: cột nullable nên `create!` cho phép bỏ qua.

### 3. Input nhận file
`app/src/http/handlers/posts.rs` (sửa):
```rust
use laravel::http::UploadedFile;
use laravel::storage;

#[laravel::input(fills = Post)]
#[validate(authenticated)]
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
    #[fill(skip)]
    #[validate(image, max_kilobytes(2048))]
    pub cover: Option<UploadedFile>,
}
```
- Không chọn file → `cover` là `None`, các rule bỏ qua.
- Nếu bài 17 dùng struct riêng cho form sửa (ví dụ `UpdatePost`), thêm field `cover` y hệt vào struct đó.

### 4. Lưu file khi tạo bài
`app/src/http/handlers/posts.rs` (sửa) — `store`:
```rust
pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(mut input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let path = match input.cover.take() {
        Some(cover) => Some(cover.store("covers").disk("public").await?),
        None => None,
    };

    let post = create!(Post { user: &user, cover_path: path, ..input }).await?;

    Ok(redirect!(show, &post))
}
```
- `input.cover.take()` lấy file ra khỏi `input` (để lại `None`), nên vẫn spread `..input` được.
- Giữ nguyên những gì bạn đã thêm ở các bài trước (log ở bài 26, flash ở bài 22…).

### 5. Đổi ảnh khi sửa bài
`app/src/http/handlers/posts.rs` (sửa) — trong `update` (bài 17), đổi tham số thành `Valid(mut input)` và chèn đoạn này **ngay trước** dòng `update!(post { ..input })`:
```rust
if let Some(cover) = input.cover.take() {
    let path = cover.store("covers").disk("public").await?;

    if let Some(old) = &post.cover_path {
        storage::disk("public")?.delete(old).await?;
    }

    update!(post { cover_path: path }).await?;
}
```
- Không chọn ảnh mới thì giữ ảnh cũ.
- Xoá file **sau khi** lưu file mới thành công, để lỗi giữa chừng không làm bài mất ảnh.

### 6. Xoá file khi xoá bài
`app/src/http/handlers/posts.rs` (sửa) — trong `destroy`, ngay trước `post.delete()`:
```rust
if let Some(path) = &post.cover_path {
    storage::disk("public")?.delete(path).await?;
}
```
- Xoá đường dẫn không tồn tại vẫn thành công, không lỗi.

### 7. URL ảnh cho trang chi tiết
`app/src/http/handlers/posts.rs` (sửa) — trong `show` (bài 18), tính URL rồi truyền thêm prop:
```rust
let cover_url = match &post.cover_path {
    Some(path) => Some(storage::disk("public")?.url(path).await?),
    None => None,
};

Ok(inertia::render("Posts/Show", props! { post, cover_url }))
```
- Giữ các prop khác bạn đã truyền (ví dụ `can`, comments…). `url()` trả `http://localhost:8686/storage/covers/<tên>.png`.
- Dùng `url()` thay vì tự ghép `/storage/...` để sau này đổi sang S3 không phải sửa frontend.

### 8. Frontend
`app/resources/js/pages/Posts/Create.tsx` (sửa) — thêm vào trong `<Form>`, sau `textarea`:
```tsx
<div>
    <input type="file" name="cover" accept="image/*" />
    {errors.cover && <p className="text-sm text-red-600">{errors.cover}</p>}
</div>
```

`app/resources/js/pages/Posts/Edit.tsx` (sửa) — thêm đúng khối trên vào form sửa.

`app/resources/js/pages/Posts/Show.tsx` (sửa) — thêm `cover_url` vào props và hiển thị:
```tsx
interface Props {
    post: Post;
    cover_url: string | null;
}

// trong JSX, phía trên tiêu đề:
{cover_url && <img src={cover_url} alt="" className="w-full rounded" />}
```
- `<Form>` của Inertia tự gửi `multipart/form-data` khi form có file.

### 9. Chạy migration
```bash
docker compose exec app laravel migrate
```

## Kiểm tra
```bash
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'   # có cột cover_path
ls app/storage/app/public/covers/
docker compose exec postgres psql -U postgres -d laravel -c 'select id, cover_path from posts where cover_path is not null'
```
- Tạo bài có ảnh PNG/JPG → trang chi tiết hiện ảnh; file xuất hiện trong `app/storage/app/public/covers/`.
- Chọn một file `.txt` (hoặc file `.txt` đổi đuôi `.png`) → form báo lỗi ở ô `cover`.
- Sửa bài, chọn ảnh khác → ảnh mới hiện, file cũ biến mất khỏi thư mục `covers`.
- Xoá bài → file ảnh của bài bị xoá.

## Lưu ý
- **File upload nằm trong bind mount:** `app/storage/app/public/` có trên máy bạn và đã được gitignore (`storage/app/.gitignore`). `migrate:fresh` **không** xoá file; chỉ xoá DB.
- **Production chạy container thì disk local không bền:** container mới là mất file, và nhiều instance không chia sẻ thư mục. Khi deploy (bài 36) nên dùng disk `s3` hoặc object storage — code giữ nguyên, chỉ đổi cấu hình disk.
- **Form gửi `PUT` kèm file:** docs nói Inertia gửi `PUT` thật nên không cần `_method`. Nếu form sửa có file mà server không nhận được dữ liệu, đổi `<Form method="post">` và thêm `<input type="hidden" name="_method" value="put" />` **trước** ô file (xem [routing.md — Form method spoofing](../../../docs/routing.md#form-method-spoofing)).
- **Muốn tự đặt tên file:** `store_as("covers", format!("{}.{ext}", post.id))` với `ext` lấy từ `cover.extension()` (đọc từ nội dung file, an toàn sau rule `image`).
