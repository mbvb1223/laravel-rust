# Lesson 30: Mail and notifications

**Docs:** [mail.md — Configuration](../../../docs/mail.md#configuration), [Mailers](../../../docs/mail.md#mailers), [Writing mailables](../../../docs/mail.md#writing-mailables), [Mail views](../../../docs/mail.md#mail-views), [Mail components](../../../docs/mail.md#mail-components), [Previewing mail](../../../docs/mail.md#previewing-mail), [Sending mail](../../../docs/mail.md#sending-mail), [notifications.md — Writing notifications](../../../docs/notifications.md#writing-notifications), [Notifiables](../../../docs/notifications.md#notifiables), [Sending notifications](../../../docs/notifications.md#sending-notifications), [Queueing notifications](../../../docs/notifications.md#queueing-notifications), [views.md — Reloading and deploying views](../../../docs/views.md#reloading-views)

## Goal
- When someone comments on your post, you get a "New comment on …" email. Commenting on your own post sends nothing.
- The email goes through the queue. In development it isn't actually sent; it's written to the log.
- Preview the email right in the browser.

## What's new
| Laravel PHP | Laravel for Rust |
|---|---|
| `class NewCommentMail extends Mailable` | `#[derive(Mailable)] struct NewCommentEmail` |
| `public function envelope(): subject: '...'` | `#[mail(subject = "New comment on {post_title}")]` |
| Blade `resources/views/mail/...blade.php` | Jinja `resources/views/mail/new-comment-email.html` |
| `<x-mail::button>`, `<x-mail::panel>` | `mail.button(...)`, `{% call mail.panel() %}` |
| `class CommentPosted extends Notification` + `via()` + `toMail()` | `struct CommentPosted` + a `#[notification] impl` with `fn mail` |
| `use Notifiable;` on `User` | `impl ReceivesMail for User` |
| `$user->notify(new CommentPosted(...))` | `notification::to(&user).queue(CommentPosted { ... }).await?` |
| `implements ShouldQueue` | call `.queue(...)` instead of `.send(...)` |
| `MAIL_MAILER=log` | same: emails are written to the log instead of being sent |

- **Mailables vs notifications:**
  - A mailable is one kind of email: a struct plus its view.
  - A notification is a message that can go out over several channels (mail, SMS, Slack). Each channel builds its own message; for example `mail` returns a mailable.
  - To send exactly one email, use a mailable directly. To notify a user, use a notification.
- **The view is named after the struct in kebab-case:** `NewCommentEmail` uses the view `resources/views/mail/new-comment-email.html`. Every field of the struct is available in the view.
- **`{{ ... }}` escapes HTML automatically**, so comment text typed by users can't inject scripts into the email.
- **Three ways to send:**
  - `queue`: the worker sends it and retries on failure. Use this in handlers.
  - `send`: send now and wait for the provider's response.
  - `send_background`: send in a task inside the current process, with no retries.
- **The email is rendered when you call `queue`**, not when the worker sends it. Its content reflects the data at the time of the comment.
- Laravel for Rust **has no built-in SMTP**. The available mailers are `resend`, `ses`, `log`, and `failover`. In development, just keep `log`.

## Steps

### 1. Let users receive mail
`app/src/models/user.rs` (edit): add at the end of the file
```rust
use laravel::mail::Address;
use laravel::notification::ReceivesMail;

impl ReceivesMail for User {
    fn mail_address(&self) -> Option<Address> {
        Some(Address::new(&self.email).with_name(&self.name))
    }
}
```
- Move the `use` lines up to the top of the file with the other `use`s.
- Returning `None` skips the mail channel for that user without an error.
- Sending a notification with a `mail` channel to a type that doesn't implement `ReceivesMail` won't compile.

### 2. Mailable and view
`app/src/mail.rs` (new)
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

`app/resources/views/mail/new-comment-email.html` (new)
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
- `laravel::mail.message` is the built-in layout, with a header (the app name), a footer, and email CSS.
- The plain-text version is generated from the HTML automatically; you don't write it yourself.

### 3. The notification
`app/src/notifications.rs` (new)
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
`app/src/lib.rs` (edit)
```rust
pub mod mail;
pub mod notifications;
```
- Channel methods (`mail`, `sms`, `slack`) are **synchronous** and can't `await`. Any data they need must be prepared before sending; here that's `url` and `post_title`.
- The second parameter (`user: &User`) is the recipient. That way one notification sent to several people produces emails with each person's own name.

### 4. Send it when a comment is posted
`app/src/http/handlers/post_comments.rs` (edit `store` from lesson 24)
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
- `post` becomes `mut post` because `load` writes the author into that same variable.
- If lesson 28 added a `CommentCreated` dispatch line after `create!`, keep it.
- `notification::to(...)` accepts a loaded relationship (`&post.user`), a `&User`, or a list of users.
- `queue` creates one job per recipient and channel. The worker inside `laravel dev` sends them.

### 5. Preview the email in the browser
`app/src/routes/web.rs` (edit): a temporary route, outside the groups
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
- A `#[derive(Mailable)]` struct implements `IntoResponse`, so the route returns the mailable directly and the browser shows the email's HTML.

## Check
- Open `http://localhost:8686/dev/mail/new-comment`: you should see the email with the app-name header, the greeting, a panel with the comment, and a "View the post" button.
- Edit the `.html` file and reload the preview: the change shows up right away, no rebuild needed. With `APP_DEBUG=true`, views are re-read from disk on every render.

Send it for real through the queue:
```bash
docker compose logs -f app | grep -i -A8 "new comment"
```
- Log in as `khien@example.com` and comment on one of Test User's posts. The `[queue]` log shows an email to `test@example.com` with the subject `New comment on …` and the email's text.
- Comment on your own post: no email shows up in the log.

## Notes
- **Remove the `/dev/mail/...` route** before deploying, or register it only in development. It doesn't require login.
- **The log mailer writes the HTML at `debug` level.** To see the HTML in the log, set `LOG_LEVEL=debug` in `app/.env`. The preview page is more convenient.
- **Sending real mail:** switch to `MAIL_MAILER=resend` and fill in the API key per [mail.md — Resend](../../../docs/mail.md#resend), or use `ses` (requires the `ses` feature). No code changes needed.
- **Using the lesson 28 event:** you can move the notification code into a new `CommentCreated` listener to keep the handler lean. Listeners run outside the request, so `route!` uses `APP_URL` to build the link.
- **Sending a single email without a notification:** `mail::to(&post.user).queue(NewCommentEmail { ... }).await?`. This needs an `impl From<&User> for Address`, as in [mail.md — Recipients](../../../docs/mail.md#recipients).
- Variables shared by every mail view: `app_name`, `app_url`, `mail_logo` (from `APP_NAME`, `APP_URL`, `MAIL_LOGO_URL`).
