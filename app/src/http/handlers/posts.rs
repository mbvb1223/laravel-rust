use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;

use crate::models::Post;

#[laravel::input(fills = Post)]
#[validate(anyone)]
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

pub async fn index() -> laravel::Result<Page> {
    let posts = Post::all().await?;

    Ok(inertia::render("Posts/Index", props! { posts }))
}

pub async fn create() -> Page {
    inertia::render("Posts/Create", ())
}

pub async fn store(Valid(input): Valid<NewPost>) -> laravel::Result<Redirect> {
    create!(Post { ..input }).await?;

    Ok(redirect!(index))
}
