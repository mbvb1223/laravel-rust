use laravel::db::seeder;
use laravel::model::create;

use crate::models::{Post, User};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    // User::factory().count(10).create().await?;

    let user = create!(User::factory() {
        name: "Test User",
        email: "test@example.com",
    })
    .await?;

    create!(Post {
        user: &user,
        title: "Hello Rust",
        body: "First post from the seeder.",
    })
    .await?;

    create!(Post {
        user: &user,
        title: "Second post",
        body: "Laravel for Rust feels like Laravel.",
    })
    .await?;

    Ok(())
}
