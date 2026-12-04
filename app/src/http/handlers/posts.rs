use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Post, PostPolicy, User};

#[laravel::input(fills = Post)]
#[validate(authenticated)]
pub struct NewPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

#[laravel::input(fills = Post)]
#[validate(authorize(PostPolicy::update, route("post")))]
pub struct EditPost {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(required)]
    pub body: String,
}

#[laravel::query]
#[derive(Serialize)]
pub struct PostFilters {
    #[validate(max_length(100))]
    search: Option<String>,
}

#[laravel::auth::page(home)]
pub async fn index(Query(filters): Query<PostFilters>) -> laravel::Result<Page> {
    let posts = Post::query()
        .filter(
            filters
                .search
                .as_ref()
                .map(|term| Post::title.contains(term) | Post::body.contains(term)),
        )
        .latest(Post::created_at)
        .order_by(Post::id.desc())
        .with(Post::user)
        .paginate(10)
        .await?
        .appends(&filters);

    Ok(inertia::render("Posts/Index", props! { posts, filters }))
}

pub async fn show(mut post: Post) -> laravel::Result<Page> {
    post.load(Post::user).await?;

    let share_url = route!(show, &post)?;

    Ok(inertia::render("Posts/Show", props! { post, share_url }))
}

pub async fn create() -> Page {
    inertia::render("Posts/Create", ())
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewPost>,
) -> laravel::Result<Redirect> {
    let post = create!(Post { user: &user, ..input }).await?;

    Ok(redirect!(show, &post))
}

pub async fn edit(user: Authenticated<User>, post: Post) -> laravel::Result<Page> {
    user.authorize(PostPolicy::update, &post).await?;

    Ok(inertia::render("Posts/Edit", props! { post }))
}

pub async fn update(mut post: Post, Valid(input): Valid<EditPost>) -> laravel::Result<Redirect> {
    update!(post { ..input }).await?;

    Ok(redirect!(show, &post))
}

pub async fn destroy(user: Authenticated<User>, post: Post) -> laravel::Result<Redirect> {
    user.authorize(PostPolicy::delete, &post).await?;

    post.delete().await?;

    Ok(redirect!(index))
}
