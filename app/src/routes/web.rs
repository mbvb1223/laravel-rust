use laravel::prelude::*;

use crate::http::handlers::{hello, posts, welcome};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/hello/{name}", hello::show);
    route.get("/posts", posts::index);
    route.get("/posts/create", posts::create);
    route.post("/posts", posts::store);

    route.fallback(async || laravel::abort(404));
}
