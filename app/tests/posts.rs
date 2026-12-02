use app::http::handlers::posts;
use app::models::Post;
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_posts_page_lists_posts(app: Application) -> laravel::Result<()> {
    create!(Post {
        title: "Hello Rust",
        body: "First post.",
    })
    .await?;

    app.get("/posts")
        .await
        .assert_inertia()
        .component("Posts/Index")
        .equals("posts.0.title", "Hello Rust");

    Ok(())
}

#[laravel::test]
async fn a_post_can_be_created(app: Application) -> laravel::Result<()> {
    app.post("/posts")
        .form([("title", "Hello Rust"), ("body", "First post.")])
        .await
        .assert_redirect_to(route!(posts::index)?);

    app.assert_database_has("posts", json!({ "title": "Hello Rust", "body": "First post." }))
        .await;

    Ok(())
}

#[laravel::test]
async fn a_post_needs_a_title_and_body(app: Application) {
    app.post("/posts")
        .from("/posts/create")
        .form([("title", ""), ("body", "")])
        .await
        .assert_redirect_back_with_errors(&["title", "body"]);

    app.assert_database_count("posts", 0).await;
}
