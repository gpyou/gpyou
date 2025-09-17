# Aggregator — Weekly Merkle Roots

This tool builds deterministic Merkle epochs from receipts, publishes artifacts, submits the root on-chain, and verifies.

- Binary: `gpy-agg`
- Config: `ops/aggregator/aggregator.toml`

## Epoch Rules

- UTC boundaries inclusive/exclusive as passed via `--from` and `--to` ISO timestamps.
- Deterministic: identical inputs → identical `root.txt` and `manifest.json`.

## Storage Layout

- Local build: `artifacts/epochs/<epoch>/`
  - `manifest.json`, `summary.json` (signed), `root.txt`, `leaves.csv`, `proofs/`, `quarantine.json` (if any), `run.log`, `reproduce.sh`.
- Publish: uploads the folder to S3/IPFS and rewrites `manifest.json.proofsBaseURI` to canonical URL.

## Funding + Submit

- Fund the `MerklePayouts` contract with at least `net_wei` for the epoch.
- Submit with `gpy-agg submit --epoch <id>`, or use `run-weekly` to do it all.

## Incident Steps

- If mismatch found at any step, do not submit. Fix inputs and rebuild.
- Re-run `build` and compare roots. If still divergent, quarantine suspicious receipts and document reasons.

## Example

```
# Build from a UTC window
gpy-agg build --epoch 2025_37 --from 2025-09-01T00:00:00Z --to 2025-09-07T23:59:59Z

# Publish (S3)
gpy-agg publish --epoch 2025_37

# Submit+verify on-chain
ETH_PRIVATE_KEY=0x... gpy-agg submit --epoch 2025_37
```

## Env Vars

- RPC_URL (fallback for config.chain.rpc_url)
- CHAIN_ID
- MERKLE_PAYOUTS_ADDR
- ETH_PRIVATE_KEY
- EPOCH_BUCKET (overrides `storage.bucket` when set for S3 publishes)
- AWS_REGION (overrides `storage.region` for S3 publishes)
- AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY (AWS credentials used by the publisher; include AWS_SESSION_TOKEN for temporary creds)
- AGG_POLICY_MIN_PAYOUT_WEI, AGG_POLICY_MAX_ZSCORE
- S3_TEST_BUCKET, S3_TEST_REGION (optional; enable the ignored end-to-end S3 test)

