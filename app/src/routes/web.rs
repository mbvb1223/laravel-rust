use laravel::prelude::*;

use crate::http::handlers::welcome;

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/hello/{name}", async |Params(name): Params<String>| format!("Hello {name}"));

    route.fallback(async || laravel::abort(404));
}
