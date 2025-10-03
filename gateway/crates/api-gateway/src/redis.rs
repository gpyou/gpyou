use anyhow::Result;
use deadpool::managed::{Metrics, Pool, RecycleError, RecycleResult};
use deadpool::Runtime;
use redis::{aio::MultiplexedConnection, Client, RedisError, Value};
use std::future::Future;

pub type RedisPool = Pool<RedisManager>;

#[derive(Clone)]
pub struct RedisManager {
    client: Client,
}

impl RedisManager {
    fn new(url: &str) -> Result<Self, RedisError> {
        let client = Client::open(url)?;
        Ok(Self { client })
    }
}

impl deadpool::managed::Manager for RedisManager {
    type Type = MultiplexedConnection;
    type Error = RedisError;

    fn create(&self) -> impl Future<Output = Result<Self::Type, Self::Error>> + Send {
        let client = self.client.clone();
        async move { client.get_multiplexed_async_connection().await }
    }

    fn recycle(
        &self,
        conn: &mut Self::Type,
        _: &Metrics,
    ) -> impl Future<Output = RecycleResult<Self::Error>> + Send {
        async move {
            redis::cmd("PING")
                .query_async::<Value>(conn)
                .await
                .map(|_: Value| ())
                .map_err(RecycleError::Backend)
        }
    }
}

pub async fn connect(url: &str) -> Result<RedisPool> {
    let manager = RedisManager::new(url)?;
    let pool = Pool::builder(manager)
        .max_size(16)
        .runtime(Runtime::Tokio1)
        .build()?;
    Ok(pool)
}
