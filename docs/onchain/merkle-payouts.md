# MerklePayouts — Weekly GPY Distribution

This contract enables weekly GPY payouts to providers via a Merkle tree. The off‑chain aggregator computes a Merkle root per epoch and publishes proofs and metadata in a manifest. Providers claim on‑chain with a Merkle proof.

## Overview

- Token: Any ERC‑20; deployed for GPY. The token address is immutable.
- Epochs: One Merkle root per weekly epoch (`uint64 epochId`).
- Roles: `DEFAULT_ADMIN_ROLE` (owner) and `ROOT_SUBMITTER_ROLE` (aggregator).
- Pausable: Admin can pause to halt submissions and claims.
- Funding: Treasury funds the contract before enabling claims for an epoch.

## Leaf and Merkle Format

- Leaf: `leaf = keccak256(abi.encodePacked(account, amount))`
  - `account`: provider’s payout address snapshot at epoch close (resolved by aggregator from ProviderRegistry).
  - `amount`: claimable amount for that epoch.
- Tree: Built with sorted pairs (commutative hashing) as expected by OpenZeppelin’s `MerkleProof`.
- Root: Stored on‑chain per epoch. Claims verify `MerkleProof.verifyCalldata(proof, root, leaf)`.

Notes:
- Snapshot principle: Provider address changes after epoch close do not affect eligibility for that closed epoch.
- The contract does not perform any provider ID resolution — leaves embed the payout addresses.

## Contract Interface

- `token() -> IERC20`: GPY token.
- `epochs(epochId) -> { merkleRoot, manifestURI, submittedAt }`.
- `claimed(epochId, account) -> bool`.
- `submitRoot(epochId, merkleRoot, manifestURI)`: Only `ROOT_SUBMITTER_ROLE` and when not paused; reverts if `merkleRoot == 0x0`.
- `claim(epochId, amount, proof)`: Transfers to `msg.sender`.
- `claimTo(epochId, to, amount, proof)`: Leaf account calls; tokens sent to `to`.
- `batchClaim(epochIds[], amounts[], proofs[][])`: Efficient multi‑epoch claims.
- Admin/Ops: `grantRootSubmitter`, `revokeRootSubmitter`, `pause`, `unpause`, `emergencyWithdraw` (admin + paused).

## Funding Procedure

1. Aggregator finalizes epoch and computes `(account, amount)` leaves for all providers.
2. Treasury funds `MerklePayouts` with the total GPY needed for the upcoming claims of that epoch.
3. Aggregator calls `submitRoot(epochId, merkleRoot, manifestURI)`.
4. UIs/CLI use `manifestURI` to fetch per‑account proofs and invoke `claim` or `claimTo`.

Recommendations:
- Keep a buffer to avoid rounding issues or last‑minute updates; `emergencyWithdraw` can recover excess (only while paused, admin‑only).
- Monitor events: `RootSubmitted`, `Claimed`, `EmergencyWithdrawal`, `Paused`, `Unpaused`.

## Manifest

The manifest is an off‑chain JSON published at `manifestURI` (e.g., `ipfs://...` or `https://...`). Suggested schema:

```
{
  "epochId": 1,
  "merkleRoot": "0x...",
  "totalAmount": "...",
  "claims": {
    "0xAccount1": { "amount": "...", "proof": ["0x..", "0x.."], "index": 0 },
    "0xAccount2": { "amount": "...", "proof": ["0x.."], "index": 1 }
  }
}
```

The on‑chain contract stores only the `manifestURI` and `merkleRoot` per epoch for transparency/audit.

## Example Claim Flow (Local/Test)

1. Submit root for `epochId = 1` with a known `(account, amount, proof)` tuple.
2. Fund the contract with the sum of `amount`s.
3. The account calls `claim(1, amount, proof)`; the transfer succeeds.
4. A second `claim` for the same `(epochId, account)` reverts `AlreadyClaimed`.

## Operations Runbook

- Grant root submitter: Admin calls `grantRootSubmitter(<aggregator>)` once per environment.
- Submit root: Aggregator calls `submitRoot(epochId, merkleRoot, manifestURI)` once per epoch.
- Pause/unpause: Admin can `pause()` to halt operations; `unpause()` to resume.
- Emergency recover: While paused, admin can `emergencyWithdraw(to, amount)` to recover excess funding.
- Ownership handoff: Use `transferOwnership(newAdmin)` followed by the new admin calling `acceptOwnership()`. The
  contract automatically grants and revokes `DEFAULT_ADMIN_ROLE` during the final step—no manual role juggling needed.

## Deploy (Arbitrum Sepolia)

Env:

```
export ARB_SEPOLIA_RPC=<https_url>
export PRIVATE_KEY=<hex_privkey>
export GPY_TOKEN_ADDR=<0x...>
export ADMIN_ADDR=<0x...>
# optional, grant on deploy
export ROOT_SUBMITTER_ADDR=<0x...>
```

Commands:

```
cd contracts
forge build
# dry run
forge script script/DeployMerklePayouts.s.sol --rpc-url "$ARB_SEPOLIA_RPC"
# broadcast + verify (requires Arbiscan API key in ETHERSCAN_API_KEY)
forge script script/DeployMerklePayouts.s.sol --rpc-url "$ARB_SEPOLIA_RPC" --broadcast --verify
```

Artifact: `contracts/addresses/arbitrum-sepolia.json`

Example JSON:

```
{ "MerklePayouts": "0x...", "GPY": "0x...", "chainId": 421614 }
```
