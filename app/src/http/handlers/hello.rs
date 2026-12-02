use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> Page {
    inertia::render("Hello", props! { name })
}


