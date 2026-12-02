use laravel::testing::prelude::*;

#[laravel::test]
async fn the_hello_page_greets_the_name_in_the_url(app: Application) {
    app.get("/hello/Khien")
        .await
        .assert_inertia()
        .component("Hello")
        .equals("name", "Khien");
}
