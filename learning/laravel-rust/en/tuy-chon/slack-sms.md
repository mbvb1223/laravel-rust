# Optional: Slack and SMS

**Docs:** [notifications.md — Writing notifications](../../../../docs/notifications.md#writing-notifications), [notifications.md — Notifiables](../../../../docs/notifications.md#notifiables), [notifications.md — Sending notifications](../../../../docs/notifications.md#sending-notifications), [sms.md — Configuration](../../../../docs/sms.md#configuration), [sms.md — Phone numbers](../../../../docs/sms.md#phone-numbers), [slack.md — Routing notifications](../../../../docs/slack.md#routing-notifications), [slack.md — Writing messages](../../../../docs/slack.md#writing-messages)

## Goal
- When there's a new comment, the post's author also gets an SMS (locally, the message is in the log) and a Slack message (if a webhook is set up).

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `via()` returns `['vonage', 'slack']` | Define `sms` / `slack` methods in the `#[notification] impl` |
| `routeNotificationForVonage()` | `impl ReceivesSms for User { fn sms_number(..) }` |
| `routeNotificationForSlack()` | `impl ReceivesSlack for User { fn slack_route(..) }` |
| `$user->notify(new X)` | `notification::to(&user).queue(X { .. }).await?` |

- By default a notification goes out on **every** channel that has a method in `#[notification]`. If the notifiable returns `None` for a channel, that channel is skipped without an error.
- The notifiable must implement the trait for every channel the notification uses, or it won't compile. `queue` creates one job per recipient per channel.
- SMS uses the `log` sender by default: it only writes to the log and sends nothing. Phone numbers must be in E.164 format, for example `+84901234567`.

## Steps
### 1. Add columns to `users`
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

`app/src/models/user.rs` (edit)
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
- `#[serde(skip)]` keeps the (secret) webhook URL out of the `auth.user` prop.

### 2. Notification
`app/src/notifications.rs` (edit, or create it and add `pub mod notifications;` to `lib.rs`)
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

### 3. Send it when a comment is created
`app/src/http/handlers/post_comments.rs` (edit, in `store`, after creating the comment)
```rust
use laravel::notification;

use crate::notifications::NewCommentAlert;

let author = User::find_or_fail(post.user_id).await?;

notification::to(&author)
    .queue(NewCommentAlert { post_title: post.title.clone(), commenter: user.name.clone() })
    .await?;
```

## Check
```bash
# app/.env: LOG_LEVEL=info,laravel::sms=debug to see the message content
docker compose exec postgres psql -U postgres -d laravel -c "update users set phone = '+84901234567' where id = 1"
docker compose logs -f app | grep -i sms
```
- Log in as Khien and comment on one of Test User's posts. The queue worker log shows the recipient number at `info` level and the message content at `debug` level.
- Slack: create a Slack app, enable **Incoming Webhooks**, add a webhook for a channel, and save its URL in Test User's `users.slack_webhook_url`. Comment again and the message shows up in that channel.
- For a user with no `phone` and no webhook, no SMS/Slack job fails, because both channels are skipped.

## Notes
- To send real SMS, switch to Telnyx: `SMS_SENDER=telnyx`, `SMS_FROM`, `TELNYX_KEY` ([Telnyx](../../../../docs/sms.md#telnyx)).
- A webhook only posts to the channel chosen when it was created; for dynamic channels or interactive buttons, use a bot token (`SLACK_BOT_TOKEN`). To let each user choose which channels they receive, add a `channels` method to the notification ([Choosing channels](../../../../docs/notifications.md#choosing-channels)). You can also add `sms` and `slack` methods straight to the lesson 30 mail notification instead of creating a new one.
