# Epoch Aggregator

Deterministically aggregates weekly usage receipts into Merkle tree artifacts that
can be published to storage and submitted on-chain.

## Usage

```rust
use clap::Parser;
use epoch_aggregator::Args;

let args = Args::try_parse_from([
    "epoch-aggregator",
    "--epoch",
    "42",
    "--publish",
]).expect("example args");
assert_eq!(args.epoch, Some(42));
assert!(args.publish);
assert!(!args.submit);
```

By default the command performs a dry-run build locally. Set `--publish` to upload
artifacts and `--submit` to also send the Merkle root to the configured chain.
