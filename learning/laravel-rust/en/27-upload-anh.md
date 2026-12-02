# Lesson 27: Uploading a cover image

**Docs:** [requests.md — Files](../../../docs/requests.md#files), [validation.md — Files](../../../docs/validation.md#files), [filesystem.md — Configuration](../../../docs/filesystem.md#configuration), [filesystem.md — The public disk](../../../docs/filesystem.md#the-public-disk), [filesystem.md — File uploads](../../../docs/filesystem.md#file-uploads), [filesystem.md — File URLs](../../../docs/filesystem.md#file-urls), [filesystem.md — Deleting files](../../../docs/filesystem.md#deleting-files), [models.md — Fill structs](../../../docs/models.md#fill-structs), [schema.md — Changing tables](../../../docs/schema.md#changing-tables)

## Goal
- The create/edit forms have an optional cover image field that accepts images ≤ 2 MB only
- Images are stored on the `public` disk, with the path in the `posts.cover_path` column
- The detail page shows the image; changing the image or deleting the post removes the old file

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `$request->file('cover')` | a `cover: Option<UploadedFile>` field in a `#[laravel::input]` struct |
| `'cover' => 'nullable\|image\|max:2048'` | `#[validate(image, max_kilobytes(2048))]` on `Option<UploadedFile>` |
| `$file->store('covers', 'public')` | `cover.store("covers").disk("public").await?` |
| `Storage::disk('public')->url($path)` | `storage::disk("public")?.url(path).await?` |
| `Storage::disk('public')->delete($path)` | `storage::disk("public")?.delete(path).await?` |
| `php artisan storage:link` | not needed: the `public` disk is already served at `/storage` |
| excluding a field from `$fillable` | `#[fill(skip)]` on a field that isn't a column |

- **3 built-in disks:** `local` (`storage/app/private`, the default, not public), `public` (`storage/app/public`, downloadable via `/storage/...`), `s3`.
- **`image` checks the file's content**, not its name: a `.txt` renamed to `.png` is still rejected; SVG is rejected too since it can contain scripts.
- **`store("covers")` picks a random name** with an extension inferred from the content. Never use `client_name()` as a path — the user controls that value.
- **`#[fill(skip)]`:** the `cover` field isn't a `posts` column, so it must be excluded from `create!`/`update!`; we handle it ourselves and write `cover_path`.
- **Size limits:** by default an upload form allows at most 16 MB and 20 files (beyond that you get `413` before the handler runs). Our `max_kilobytes` is smaller, so nothing to adjust.

## Steps
### 1. Migration adding the column
```bash
docker compose exec app laravel make:migration add_cover_path_to_posts_table
```
`app/database/migrations/<timestamp>_add_cover_path_to_posts_table.rs` (edit the generated file):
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
- The column is nullable, so it can be added straight to a table with data, no backfill like in lesson 15.

### 2. Model
`app/src/models/post.rs` (edit) — add the field after `body`:
```rust
pub cover_path: Option<String>,
```
- `PostFactory` (lesson 25) needs no change: the column is nullable, so `create!` lets you omit it.

### 3. Input that accepts a file
`app/src/http/handlers/posts.rs` (edit):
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
- No file chosen → `cover` is `None` and the rules are skipped.
- If lesson 17 uses a separate struct for the edit form (e.g. `UpdatePost`), add the same `cover` field to it.

### 4. Store the file when creating a post
`app/src/http/handlers/posts.rs` (edit) — `store`:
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
- `input.cover.take()` moves the file out of `input` (leaving `None`), so you can still spread `..input`.
- Keep whatever you added in earlier lessons (logging from lesson 26, flash from lesson 22…).

### 5. Replace the image when editing
`app/src/http/handlers/posts.rs` (edit) — in `update` (lesson 17), change the parameter to `Valid(mut input)` and insert this **right before** the `update!(post { ..input })` line:
```rust
if let Some(cover) = input.cover.take() {
    let path = cover.store("covers").disk("public").await?;

    if let Some(old) = &post.cover_path {
        storage::disk("public")?.delete(old).await?;
    }

    update!(post { cover_path: path }).await?;
}
```
- No new image chosen → the old one stays.
- Delete the old file **after** the new one is stored successfully, so a failure halfway doesn't leave the post without an image.

### 6. Delete the file when deleting the post
`app/src/http/handlers/posts.rs` (edit) — in `destroy`, right before `post.delete()`:
```rust
if let Some(path) = &post.cover_path {
    storage::disk("public")?.delete(path).await?;
}
```
- Deleting a path that doesn't exist still succeeds, no error.

### 7. Image URL for the detail page
`app/src/http/handlers/posts.rs` (edit) — in `show` (lesson 18), compute the URL and pass an extra prop:
```rust
let cover_url = match &post.cover_path {
    Some(path) => Some(storage::disk("public")?.url(path).await?),
    None => None,
};

Ok(inertia::render("Posts/Show", props! { post, cover_url }))
```
- Keep the other props you already pass (e.g. `can`, comments…). `url()` returns `http://localhost:8686/storage/covers/<name>.png`.
- Use `url()` instead of building `/storage/...` yourself, so switching to S3 later needs no frontend change.

### 8. Frontend
`app/resources/js/pages/Posts/Create.tsx` (edit) — add inside `<Form>`, after the `textarea`:
```tsx
<div>
    <input type="file" name="cover" accept="image/*" />
    {errors.cover && <p className="text-sm text-red-600">{errors.cover}</p>}
</div>
```

`app/resources/js/pages/Posts/Edit.tsx` (edit) — add the same block to the edit form.

`app/resources/js/pages/Posts/Show.tsx` (edit) — add `cover_url` to the props and render it:
```tsx
interface Props {
    post: Post;
    cover_url: string | null;
}

// in the JSX, above the title:
{cover_url && <img src={cover_url} alt="" className="w-full rounded" />}
```
- Inertia's `<Form>` sends `multipart/form-data` automatically when the form has a file.

### 9. Run the migration
```bash
docker compose exec app laravel migrate
```

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c '\d posts'   # has a cover_path column
ls app/storage/app/public/covers/
docker compose exec postgres psql -U postgres -d laravel -c 'select id, cover_path from posts where cover_path is not null'
```
- Create a post with a PNG/JPG → the detail page shows the image; the file appears in `app/storage/app/public/covers/`.
- Pick a `.txt` file (or a `.txt` renamed to `.png`) → the form shows an error on the `cover` field.
- Edit the post and pick another image → the new image shows, the old file disappears from `covers`.
- Delete the post → its image file is deleted.

## Notes
- **Uploads live in the bind mount:** `app/storage/app/public/` exists on your machine and is already gitignored (`storage/app/.gitignore`). `migrate:fresh` does **not** delete files; it only wipes the DB.
- **In production containers, a local disk isn't durable:** a new container loses the files, and multiple instances don't share the directory. When deploying (lesson 36), use the `s3` disk or object storage — the code stays the same, only the disk config changes.
- **Sending `PUT` with a file:** the docs say Inertia sends a real `PUT`, so `_method` isn't needed. If the edit form with a file doesn't reach the server with data, switch to `<Form method="post">` and add `<input type="hidden" name="_method" value="put" />` **before** the file input (see [routing.md — Form method spoofing](../../../docs/routing.md#form-method-spoofing)).
- **To choose the file name yourself:** `store_as("covers", format!("{}.{ext}", post.id))` with `ext` from `cover.extension()` (read from the file content, safe after the `image` rule).
