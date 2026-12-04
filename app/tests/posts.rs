use app::http::handlers::{posts, sessions};
use app::models::{Post, User};
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_posts_page_lists_posts(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    create!(Post {
        user: &user,
        title: "Hello Rust",
        body: "First post.",
    })
    .await?;

    app.get("/posts")
        .await
        .assert_inertia()
        .component("Posts/Index")
        .equals("posts.data.0.title", "Hello Rust");

    Ok(())
}

#[laravel::test]
async fn guests_are_sent_to_login_instead_of_creating_posts(app: Application) -> laravel::Result<()> {
    app.get("/posts/create")
        .await
        .assert_redirect_to(route!(sessions::create)?);

    app.post("/posts")
        .form([("title", "Hello Rust"), ("body", "First post.")])
        .await
        .assert_redirect_to(route!(sessions::create)?);

    app.assert_database_count("posts", 0).await;

    Ok(())
}

#[laravel::test]
async fn users_can_create_a_post(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    let response = app
        .post("/posts")
        .acting_as(&user)
        .form([("title", "Hello Rust"), ("body", "First post.")])
        .await;

    let post = Post::query().first_or_fail().await?;
    response.assert_redirect_to(route!(posts::show, &post)?);

    app.assert_database_has("posts", json!({ "title": "Hello Rust", "body": "First post." }))
        .await;

    Ok(())
}

#[laravel::test]
async fn a_post_needs_a_title_and_body(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.post("/posts")
        .acting_as(&user)
        .from("/posts/create")
        .form([("title", ""), ("body", "")])
        .await
        .assert_redirect_back_with_errors(&["title", "body"]);

    app.assert_database_count("posts", 0).await;

    Ok(())
}
