# GPYou Provider Registry

Source of truth for mapping a provider's off‑chain `providerId` (bytes32) to its on‑chain `payoutAddress` and `metadataURI` on Arbitrum. This enables providers to later claim Merkle payouts keyed by `providerId`.

Contract: `contracts/src/ProviderRegistry.sol`

## Concepts

- providerId: bytes32 identifier derived off‑chain. Recommended: `keccak256("gpyou:provider:" || providerUUID)` where `providerUUID` is a stable, unique ID assigned during onboarding.
- payoutAddress: current address authorized to receive payouts and self‑update fields.
- metadataURI: off‑chain URI (IPFS/HTTPS) with KYC‑lite, benchmark, region, etc.
- status: lifecycle for providers — `Active`, `Suspended`, `Retired`. `None` is reserved for "not registered".

Notes:
- Self‑service updates are gated by the current `payoutAddress` to mitigate account loss; admin override exists for recovery.
- No on‑chain enumeration. Off‑chain services should index events.
- Future: add EIP‑712 signed ops and optional AccessControl roles for multiple admins.

## Who calls what?

- Admin (owner):
  - `register(providerId, payout, uri)` — creates a new provider (status `Active`).
  - `adminUpdate(providerId, newPayout, newURI, newStatus)` — zero/empty means "leave as‑is"; emits events per changed field.
  - `setStatus(providerId, newStatus)` — change status (cannot set to `None`).
  - `pause()` / `unpause()` — disables/enables mutations. Reads always available.

- Provider (current `payoutAddress`):
  - `updatePayoutSelf(providerId, newPayout)` — change own payout address.
  - `updateMetadataSelf(providerId, newURI)` — update metadata URI.

## How Merkle payouts will use it

- The Merkle distributor will track amounts per `providerId` per epoch.
- At claim time, the contract resolves `payoutAddress = ProviderRegistry.getProvider(providerId)`, and transfers to that address upon valid proof.
- This ensures an updated payout address receives funds without changing historical trees.

## Deploy (Arbitrum Sepolia)

Env:

```bash
export ARB_SEPOLIA_RPC=<https_url>
export PRIVATE_KEY=<hex_privkey>
```

Commands:

```bash
cd contracts
forge build
forge script script/DeployProviderRegistry.s.sol --broadcast --rpc-url "$ARB_SEPOLIA_RPC"
```

Artifact: `contracts/addresses/arbitrum-sepolia.json`

```json
{ "ProviderRegistry": "<address>", "chainId": 421614 }
```

## Indexing

Listen to:
- `ProviderRegistered(providerId, payoutAddress, metadataURI)`
- `PayoutUpdated(providerId, oldPayout, newPayout)`
- `MetadataUpdated(providerId, oldURI, newURI)`
- `StatusChanged(providerId, oldStatus, newStatus)`

These events are the canonical source for building mirrors or caches.

