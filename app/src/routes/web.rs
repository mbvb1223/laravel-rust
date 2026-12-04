use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::prelude::*;

use crate::http::handlers::{hello, posts, sessions, welcome};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/hello/{name}", hello::show);
    route.get("/posts", posts::index);
    route.get("/posts/{post}", posts::show);

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.post("/login", sessions::store);
    });

    route.middleware(Authenticate).group(|route| {
        route.get("/posts/create", posts::create);
        route.post("/posts", posts::store);
        route.get("/posts/{post}/edit", posts::edit);
        route.put("/posts/{post}", posts::update);
        route.delete("/posts/{post}", posts::destroy);
        route.post("/logout", sessions::destroy);
    });

    route.fallback(async || laravel::abort(404));
}
