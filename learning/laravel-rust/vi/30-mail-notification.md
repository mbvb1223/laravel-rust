# Bài 30: Mail và notification

**Docs:** [mail.md — Configuration](../../../docs/mail.md#configuration), [Mailers](../../../docs/mail.md#mailers), [Writing mailables](../../../docs/mail.md#writing-mailables), [Mail views](../../../docs/mail.md#mail-views), [Mail components](../../../docs/mail.md#mail-components), [Previewing mail](../../../docs/mail.md#previewing-mail), [Sending mail](../../../docs/mail.md#sending-mail), [notifications.md — Writing notifications](../../../docs/notifications.md#writing-notifications), [Notifiables](../../../docs/notifications.md#notifiables), [Sending notifications](../../../docs/notifications.md#sending-notifications), [Queueing notifications](../../../docs/notifications.md#queueing-notifications), [views.md — Reloading and deploying views](../../../docs/views.md#reloading-views)

## Mục tiêu
- Khi có người comment vào bài của bạn, bạn nhận một email "New comment on …". Tự comment vào bài của mình thì không có email.
- Email được gửi qua queue. Khi dev, email không gửi thật mà được in ra log.
- Xem trước giao diện email ngay trên trình duyệt.

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `class NewCommentMail extends Mailable` | `#[derive(Mailable)] struct NewCommentEmail` |
| `public function envelope(): subject: '...'` | `#[mail(subject = "New comment on {post_title}")]` |
| Blade `resources/views/mail/...blade.php` | Jinja `resources/views/mail/new-comment-email.html` |
| `<x-mail::button>`, `<x-mail::panel>` | `mail.button(...)`, `{% call mail.panel() %}` |
| `class CommentPosted extends Notification` + `via()` + `toMail()` | `struct CommentPosted` + `#[notification] impl` có `fn mail` |
| `use Notifiable;` trên `User` | `impl ReceivesMail for User` |
| `$user->notify(new CommentPosted(...))` | `notification::to(&user).queue(CommentPosted { ... }).await?` |
| `implements ShouldQueue` | gọi `.queue(...)` thay cho `.send(...)` |
| `MAIL_MAILER=log` | giống hệt: email được ghi vào log thay vì gửi |

- **Mailable và notification:**
  - Mailable là một loại email: struct cùng view của nó.
  - Notification là một thông báo có thể đi qua nhiều kênh (mail, SMS, Slack). Mỗi kênh dựng message của mình, ví dụ `mail` trả về một mailable.
  - Chỉ cần gửi đúng một email thì dùng mailable trực tiếp. Thông báo cho user thì dùng notification.
- **View đặt tên theo struct dạng kebab-case:** `NewCommentEmail` dùng view `resources/views/mail/new-comment-email.html`. Mọi field của struct đều dùng được trong view.
- **`{{ ... }}` tự escape HTML**, nên nội dung comment do người dùng nhập không chèn được script vào email.
- **Ba cách gửi:**
  - `queue`: worker gửi và tự retry. Nên dùng trong handler.
  - `send`: gửi ngay và chờ provider trả lời.
  - `send_background`: gửi bằng task trong process hiện tại, không retry.
- **Email được render lúc gọi `queue`**, chứ không phải lúc worker gửi. Nội dung là dữ liệu tại thời điểm comment.
- Laravel for Rust **không có sẵn SMTP**. Các mailer có sẵn là `resend`, `ses`, `log`, `failover`. Khi dev, cứ để `log`.

## Các bước

### 1. User nhận được mail
`app/src/models/user.rs` (sửa): thêm vào cuối file
```rust
use laravel::mail::Address;
use laravel::notification::ReceivesMail;

impl ReceivesMail for User {
    fn mail_address(&self) -> Option<Address> {
        Some(Address::new(&self.email).with_name(&self.name))
    }
}
```
- Đặt các `use` lên đầu file cùng các `use` khác.
- Trả `None` thì kênh mail bị bỏ qua cho user đó, không báo lỗi.
- Gửi một notification có kênh `mail` tới một kiểu chưa implement `ReceivesMail` sẽ không compile.

### 2. Mailable và view
`app/src/mail.rs` (mới)
```rust
use laravel::mail::Mailable;

#[derive(Mailable)]
#[mail(subject = "New comment on {post_title}")]
pub struct NewCommentEmail {
    pub name: String,
    pub post_title: String,
    pub commenter: String,
    pub body: String,
    pub url: String,
}
```

`app/resources/views/mail/new-comment-email.html` (mới)
```html
{% extends "laravel::mail.message" %}
{% import "laravel::mail.components" as mail %}

{% block content %}
    <h1>Hi {{ name }},</h1>
    <p>{{ commenter }} commented on your post "{{ post_title }}":</p>

    {% call mail.panel() %}
        {{ body }}
    {% endcall %}

    {{ mail.button("View the post", url) }}
{% endblock %}
```
- `laravel::mail.message` là layout có sẵn, gồm header (tên app), footer và CSS cho email.
- Bản text (plain-text) được tự sinh từ bản HTML, không cần viết thêm.

### 3. Notification
`app/src/notifications.rs` (mới)
```rust
use laravel::mail::Mailable;
use laravel::notification;

use crate::mail::NewCommentEmail;
use crate::models::User;

pub struct CommentPosted {
    pub post_title: String,
    pub commenter: String,
    pub body: String,
    pub url: String,
}

#[notification]
impl CommentPosted {
    fn mail(&self, user: &User) -> impl Mailable {
        NewCommentEmail {
            name: user.name.clone(),
            post_title: self.post_title.clone(),
            commenter: self.commenter.clone(),
            body: self.body.clone(),
            url: self.url.clone(),
        }
    }
}
```
`app/src/lib.rs` (sửa)
```rust
pub mod mail;
pub mod notifications;
```
- Các method kênh (`mail`, `sms`, `slack`) là hàm **đồng bộ**, không `await` được. Dữ liệu cần dùng phải chuẩn bị sẵn trước khi gửi, ở đây là `url` và `post_title`.
- Tham số thứ hai (`user: &User`) là người nhận. Nhờ vậy cùng một notification gửi cho nhiều người thì mỗi email có tên riêng.

### 4. Gửi khi có comment mới
`app/src/http/handlers/post_comments.rs` (sửa `store` của bài 24)
```rust
use laravel::notification;

use crate::notifications::CommentPosted;

pub async fn store(
    mut post: Post,
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Redirect> {
    let comment = create!(post.comments() { user: &user, ..input }).await?;

    if post.user_id != user.id {
        post.load(Post::user).await?;

        notification::to(&post.user)
            .queue(CommentPosted {
                post_title: post.title.clone(),
                commenter: user.name.clone(),
                body: comment.body.clone(),
                url: route!(posts::show, &post)?,
            })
            .await?;
    }

    Ok(redirect!(posts::show, &post))
}
```
- `post` đổi thành `mut post` vì `load` ghi tác giả vào chính biến đó.
- Nếu bài 28 đã thêm dòng dispatch `CommentCreated` sau `create!`, giữ nguyên dòng đó.
- `notification::to(...)` nhận được quan hệ đã load (`&post.user`), một `&User`, hoặc một danh sách user.
- `queue` tạo một job cho mỗi người nhận và mỗi kênh. Worker trong `laravel dev` sẽ gửi.

### 5. Xem trước email trên trình duyệt
`app/src/routes/web.rs` (sửa): route tạm thời, ngoài các nhóm
```rust
use crate::mail::NewCommentEmail;

route.get("/dev/mail/new-comment", async || NewCommentEmail {
    name: "Khien".into(),
    post_title: "Hello Rust".into(),
    commenter: "Test User".into(),
    body: "Nice post!".into(),
    url: "http://localhost:8686/posts/1".into(),
});
```
- Struct `#[derive(Mailable)]` tự implement `IntoResponse`, nên route trả thẳng mailable và trình duyệt hiện bản HTML của email.

## Kiểm tra
- Mở `http://localhost:8686/dev/mail/new-comment`: thấy email có header tên app, lời chào, khung chứa comment, nút "View the post".
- Sửa file `.html` rồi reload trang preview: thấy thay đổi ngay, không cần build lại. Khi `APP_DEBUG=true`, view được đọc lại từ đĩa mỗi lần render.

Gửi thật qua queue:
```bash
docker compose logs -f app | grep -i -A8 "new comment"
```
- Đăng nhập bằng `khien@example.com`, comment vào một bài của Test User. Trong log của `[queue]` có email gửi tới `test@example.com`, subject `New comment on …` và phần text của email.
- Comment vào bài của chính mình: không có email nào trong log.

## Lưu ý
- **Xoá route `/dev/mail/...`** trước khi deploy, hoặc chỉ đăng ký nó khi dev. Route này không cần đăng nhập.
- **Log mailer ghi phần HTML ở mức `debug`.** Muốn xem HTML trong log thì đặt `LOG_LEVEL=debug` trong `app/.env`. Xem bằng trang preview thì tiện hơn.
- **Gửi mail thật:** đổi `MAIL_MAILER=resend` và điền API key theo [mail.md — Resend](../../../docs/mail.md#resend), hoặc `ses` (cần bật feature `ses`). Code không cần sửa gì.
- **Dùng event của bài 28:** có thể đưa đoạn gửi notification vào một listener mới của `CommentCreated` cho handler gọn hơn. Listener chạy ngoài request, nên `route!` sẽ dùng `APP_URL` để sinh link.
- **Gửi một email không qua notification:** `mail::to(&post.user).queue(NewCommentEmail { ... }).await?`. Cần thêm `impl From<&User> for Address` như trong [mail.md — Recipients](../../../docs/mail.md#recipients).
- Biến dùng chung trong mọi mail view: `app_name`, `app_url`, `mail_logo` (lấy từ `APP_NAME`, `APP_URL`, `MAIL_LOGO_URL`).
