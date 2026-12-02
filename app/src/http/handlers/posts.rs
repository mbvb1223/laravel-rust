use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;

use crate::models::{Post, User};

#[laravel::input(fills = Post)]
#[validate(authenticated)]
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

#[laravel::auth::page(home)]
pub async fn index() -> laravel::Result<Page> {
    let posts = Post::query().with(Post::user).get().await?;

    Ok(inertia::render("Posts/Index", props! { posts }))
}

pub async fn create() -> Page {
    inertia::render("Posts/Create", ())
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    create!(Post { user: &user, ..input }).await?;

    Ok(redirect!(index))
}
