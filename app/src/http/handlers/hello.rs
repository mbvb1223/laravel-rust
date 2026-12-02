use laravel::prelude::*;

pub async fn show(Params(name): Params<String>) -> String {
    format!("Hello {name}")
}
