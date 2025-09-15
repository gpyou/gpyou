# Provider Earnings & Claims

This guide shows how to claim your weekly Merkle earnings via the website and CLI.

## Website

- Visit `/providers/earnings`.
- Connect your wallet (Arbitrum or Arbitrum Sepolia as configured).
- The page lists recent epochs, loads the manifest, fetches your proof, verifies it locally, and shows status per epoch.
- Click "View" on a row to see details (root, your leaf, proof length, verification result).
- Click "Claim" to submit on-chain. Use "Claim to another address" in the dialog to call `claimTo`.
- Notifications show transaction hash on success, or friendly errors when reverts occur (AlreadyClaimed, InvalidProof).

Environment (website):

- `NEXT_PUBLIC_MERKLE_PAYOUTS_ADDR=0x...`
- `NEXT_PUBLIC_CHAIN_ID=42161` (or 421614)
- `NEXT_PUBLIC_ARBITRUM_RPC=https://...`
- Optional: `NEXT_PUBLIC_IPFS_GATEWAY=https://ipfs.io/ipfs/`

Static registry:

- Add recent epoch ids in `website/public/epochs.json`, e.g. `["2025_37", 202537]` or as integers.

## CLI

Build:

```
cd tools/claim-cli
go build -o gpy-claim ./...
```

Common flags:

- `--rpc <url>`: RPC endpoint (also reads `RPC_URL`).
- `--contract <addr>`: MerklePayouts address (also `CLAIM_CONTRACT_ADDR`).
- `--json`: JSON output for scripting.

Commands:

- Status:
  `./gpy-claim status --account 0xYourAddr --epochs 2025_37,2025_38 --rpc $RPC --contract 0xMerklePayouts`

- Verify:
  `./gpy-claim verify --epoch 2025_37 --account 0xYourAddr --rpc $RPC --contract 0xMerklePayouts`

- Claim (dry-run):
  `./gpy-claim claim --epoch 2025_37 --account 0xYourAddr --rpc $RPC --contract 0xMerklePayouts --key $PRIVATE_KEY --dry-run`

- Claim (send):
  `./gpy-claim claim --epoch 2025_37 --account 0xYourAddr --rpc $RPC --contract 0xMerklePayouts --key $PRIVATE_KEY`

Security notes:

- Private keys are only read from `--key` or `PRIVATE_KEY` and never logged.
- The CLI always re-verifies the proof locally and checks `claimed()` before sending.

Troubleshooting:

- Root mismatch: If manifest root differs from on-chain root, the website blocks claims and the CLI exits with an error. Contact support and share the epoch id and URIs.
- Manifest down: The website shows "Manifest Unavailable"; retry later or copy the URI to fetch manually. CLI will exit with a fetch error.
- Already claimed: Website disables claim and shows Claimed; CLI exits non-zero with "already claimed".

