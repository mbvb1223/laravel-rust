use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
        })
        .await?;

    // Posts written before authors existed are given to the first user.
    tx.query("update posts set user_id = (select min(id) from users)")
        .statement()
        .await?;

    tx.schema()
        .alter("posts", |table| {
            table.foreign_id("user_id").change();
        })
        .await
}
