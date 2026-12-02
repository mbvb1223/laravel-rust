# Tuỳ chọn: Slack và SMS

**Docs:** [notifications.md — Writing notifications](../../../../docs/notifications.md#writing-notifications), [notifications.md — Notifiables](../../../../docs/notifications.md#notifiables), [notifications.md — Sending notifications](../../../../docs/notifications.md#sending-notifications), [sms.md — Configuration](../../../../docs/sms.md#configuration), [sms.md — Phone numbers](../../../../docs/sms.md#phone-numbers), [slack.md — Routing notifications](../../../../docs/slack.md#routing-notifications), [slack.md — Writing messages](../../../../docs/slack.md#writing-messages)

## Mục tiêu
- Khi có comment mới, tác giả bài nhận thêm tin SMS (ở local, tin nằm trong log) và tin Slack (nếu đã gắn webhook).

## Kiến thức mới
| Laravel PHP | Laravel for Rust |
|---|---|
| `via()` trả `['vonage', 'slack']` | Định nghĩa method `sms` / `slack` trong `#[notification] impl` |
| `routeNotificationForVonage()` | `impl ReceivesSms for User { fn sms_number(..) }` |
| `routeNotificationForSlack()` | `impl ReceivesSlack for User { fn slack_route(..) }` |
| `$user->notify(new X)` | `notification::to(&user).queue(X { .. }).await?` |

- Mặc định notification gửi qua **mọi** channel có method trong `#[notification]`. Notifiable trả `None` cho channel nào thì channel đó bị bỏ qua mà không báo lỗi.
- Notifiable phải implement trait của mọi channel mà notification dùng, thiếu thì không compile. `queue` tạo một job cho mỗi người nhận và mỗi channel.
- SMS mặc định dùng sender `log`: chỉ ghi log, không gửi thật. Số điện thoại phải ở dạng E.164, ví dụ `+84901234567`.

## Các bước
### 1. Thêm cột cho `users`
```bash
docker compose exec app laravel make:migration add_phone_and_slack_webhook_url_to_users_table
```
```rust
use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("phone").nullable();
            table.string("slack_webhook_url").nullable();
        })
        .await
}
```

`app/src/models/user.rs` (sửa)
```rust
use laravel::notification::{ReceivesSlack, ReceivesSms};
use laravel::slack::Route;
use laravel::sms::PhoneNumber;

pub struct User {
    // ...
    pub phone: Option<String>,
    #[serde(skip)]
    pub slack_webhook_url: Option<String>,
    // ...
}

impl ReceivesSms for User {
    fn sms_number(&self) -> Option<PhoneNumber> {
        self.phone.as_deref().map(PhoneNumber::new)
    }
}

impl ReceivesSlack for User {
    fn slack_route(&self) -> Option<Route> {
        self.slack_webhook_url.as_deref().map(Route::webhook)
    }
}
```
- `#[serde(skip)]` giữ webhook URL (bí mật) khỏi prop `auth.user`.

### 2. Notification
`app/src/notifications.rs` (sửa, hoặc tạo mới và thêm `pub mod notifications;` vào `lib.rs`)
```rust
use laravel::notification;
use laravel::slack::{self, Message, Section};

use crate::models::User;

pub struct NewCommentAlert {
    pub post_title: String,
    pub commenter: String,
}

#[notification]
impl NewCommentAlert {
    fn sms(&self, _user: &User) -> String {
        format!("{} commented on \"{}\"", self.commenter, self.post_title)
    }

    fn slack(&self, _user: &User) -> Message {
        Message::new(format!("New comment on {}", self.post_title)).section(Section::new(slack::markdown!(
            "*{}* commented on *{}*.",
            self.commenter,
            self.post_title,
        )))
    }
}
```

### 3. Gửi khi có comment
`app/src/http/handlers/post_comments.rs` (sửa, trong `store`, sau khi tạo comment)
```rust
use laravel::notification;

use crate::notifications::NewCommentAlert;

let author = User::find_or_fail(post.user_id).await?;

notification::to(&author)
    .queue(NewCommentAlert { post_title: post.title.clone(), commenter: user.name.clone() })
    .await?;
```

## Kiểm tra
```bash
# app/.env: LOG_LEVEL=info,laravel::sms=debug để thấy nội dung tin
docker compose exec postgres psql -U postgres -d laravel -c "update users set phone = '+84901234567' where id = 1"
docker compose logs -f app | grep -i sms
```
- Đăng nhập bằng Khien rồi comment vào bài của Test User. Log của queue worker hiện số người nhận ở mức `info` và nội dung tin ở mức `debug`.
- Slack: tạo Slack app, bật **Incoming Webhooks**, thêm webhook cho một channel rồi lưu URL vào `users.slack_webhook_url` của Test User. Comment lần nữa thì tin hiện trong channel đó.
- User không có `phone` và không có webhook thì không có job SMS/Slack nào bị lỗi, vì hai channel đó được bỏ qua.

## Lưu ý
- Gửi SMS thật thì đổi sang Telnyx: `SMS_SENDER=telnyx`, `SMS_FROM`, `TELNYX_KEY` ([Telnyx](../../../../docs/sms.md#telnyx)).
- Webhook chỉ gửi tới channel đã chọn lúc tạo; muốn chọn channel động hoặc có nút bấm thì dùng bot token (`SLACK_BOT_TOKEN`). Muốn mỗi user tự chọn nhận channel nào thì thêm method `channels` vào notification ([Choosing channels](../../../../docs/notifications.md#choosing-channels)). Cũng có thể thêm method `sms`, `slack` thẳng vào notification gửi mail của bài 30 thay vì tạo notification mới.
