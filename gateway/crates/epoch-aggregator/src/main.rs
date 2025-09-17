use anyhow::Result;
use clap::Parser;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args = epoch_aggregator::Args::parse();
    epoch_aggregator::run(args).await
}
