use anyhow::Result;
use sqlx::{postgres::PgPoolOptions, Pool, Postgres};

pub type Db = Pool<Postgres>;

pub async fn connect(database_url: &str) -> Result<Db> {
    // Use a lazy pool so startup doesn't fail when DB is unreachable.
    // Connections are established on first use.
    let pool: Db = PgPoolOptions::new()
        .max_connections(10)
        .connect_lazy(database_url)?;
    Ok(pool)
}
