import { forModel } from "@/lib/pricing";
export const dynamic = "force-dynamic";

export default async function MerklePayoutsPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
    Cout: nano.usd_per_1k_output * 1000,
  };
  const hero = {
    title: "Merkle Payouts — Weekly Roots & Claim Proofs",
    kicker: "On-chain module • Arbitrum",
    blurb:
      "Providers claim GPY weekly by submitting a Merkle proof against the epoch root. " +
      "Leaves are computed from signed usage receipts; epoch metadata records the oracle ρ and totals.",
  };

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      {/* HERO */}
      <section className="px-6 pt-16 pb-8 md:pt-24">
        <div className="mx-auto max-w-5xl">
          <span className="inline-block rounded-full border px-3 py-1 text-xs text-neutral-300 border-neutral-800">
            {hero.kicker}
          </span>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">
            {hero.title}
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">{hero.blurb}</p>
          <div className="mt-5 flex flex-wrap gap-2 text-sm">
            <a
              href="/docs/onchain/gpy-token"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Token overview
            </a>
            <a
              href="/docs/onchain/emissions"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Emissions
            </a>
          </div>
        </div>
      </section>

      {/* WHY MERKLE */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {[
            ["Goal", "Trust-minimized weekly payouts"],
            ["Proof size", "O(log N) per claim"],
            ["Provenance", "Co-signed receipts → leaf"],
          ].map(([t, d]) => (
            <div
              key={t}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5"
            >
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                {t}
              </div>
              <div className="mt-1 text-xl font-semibold text-neutral-50">
                {d}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* DATA STRUCTURES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Data structures</h2>
          <p className="mt-2 text-neutral-300">
            Claims verify inclusion of a leaf under the epoch Merkle root. The
            on-chain contract stores <span className="font-mono">merkleRoot[epoch]</span> and
            minimal epoch metadata for auditability.
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Leaf (canonical)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// abi.encodePacked(provider, epoch, amountWei)
leaf = keccak256(abi.encodePacked(
  0xProviderAddr,
  uint256(epoch),
  uint256(amountWei) // GPY, 18 decimals
));`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                The aggregator also records USD subtotals, receipt_count, and a
                leaf hash in off-chain JSON for audit, but the on-chain proof
                uses the compact triple above.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">EpochMetadata (on-chain)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`struct EpochMeta {
  uint256 rhoUsdPerGpy;   // ρ_e
  bool    rhoClamped;     // ±10% clamp flag
  uint256 totalGpyWei;    // sum of all leaves
  uint64  claimWindowEnds;
}`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Posted alongside <span className="font-mono">merkleRoot[epoch]</span> by an authorized poster (multisig).
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Receipt (simplified JSON)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "model_tier": "Nano|Small|Large",
  "prompt_tokens": 412,
  "output_tokens": 1024,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} },
  "ts_start": 1724551001, "ts_end": 1724551002,
  "status": "ok",
  "gateway_sig": "0x…", "provider_sig": "0x…"
}`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Co-signed; ground truth for weekly aggregation.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Epoch metadata (JSON mirror)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "merkle_root": "0xroot",
  "rho_usd_per_gpy": "0.50",
  "rho_source": "internal_peg|vwap_twap",
  "rho_change_clamped": true,
  "payout_share": "0.60",
  "qos_bounds": { "min": 0.90, "max": 1.10 },
  "total_gpy": "1234567.89",
  "claim_window_ends": 1725155800
}`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* CONTRACT SURFACE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Contract surface (conceptual ABI)</h2>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Posting a root</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`function postEpoch(
  uint256 epoch,
  bytes32 merkleRoot,
  EpochMeta calldata meta
) external onlyRole(POSTER);`}</pre>
              <ul className="mt-2 list-disc pl-5 text-neutral-300 text-sm">
                <li>Authorized poster is a multisig; emits <span className="font-mono">EpochRootPosted</span>.</li>
                <li>Re-posting forbidden once claims start.</li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Claiming</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`function claim(
  uint256 epoch,
  address provider,
  uint256 amountWei,
  bytes32[] calldata proof
) external nonReentrant;`}</pre>
              <ul className="mt-2 list-disc pl-5 text-neutral-300 text-sm">
                <li>Checks <span className="font-mono">isClaimed[epoch][provider]</span> (idempotent).</li>
                <li>Verifies leaf with <span className="font-mono">MerkleProof.verify</span>.</li>
                <li>Transfers GPY on success; emits <span className="font-mono">Claimed</span>.</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Events</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`event EpochRootPosted(uint256 indexed epoch, bytes32 root, uint256 rhoUsdPerGpy, bool rhoClamped, uint256 totalGpyWei);
event Claimed(uint256 indexed epoch, address indexed provider, uint256 amountWei);`}</pre>
          </div>
        </div>
      </section>

      {/* EXPORT & CLI */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Exported proof & CLI</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Exported JSON (from dashboard/CLI)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "provider": "0xProviderAddr",
  "amountWei": "246900000000000000000",
  "leaf": "0xLeaf",
  "proof": ["0x..", "0x..", "0x.."]
}`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Amounts use 18 decimals. Ensure your payout address matches your registered provider.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Claim via viem (Node)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import { createPublicClient, createWalletClient, http, parseAbi, Hex } from "viem";
import { arbitrum } from "viem/chains";

const abi = parseAbi([
  "function claim(uint256 epoch,address provider,uint256 amountWei,bytes32[] proof) external",
]);
const client = createWalletClient({ chain: arbitrum, transport: http() });
const contract = { address: "0xPayouts", abi } as const;

await client.writeContract({
  ...contract,
  functionName: "claim",
  args: [121n, "0xProviderAddr", 246900000000000000000n, [
    "0x...", "0x...", "0x..."
  ] as Hex[]],
});`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* FAILURE MODES & GUARDS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Failure modes & guardrails</h2>
          <ul className="mt-3 list-disc pl-5 text-neutral-300">
            <li><span className="font-medium">Invalid proof:</span> re-export proof; confirm payout address.</li>
            <li><span className="font-medium">Already claimed:</span> idempotent protection rejects duplicates.</li>
            <li><span className="font-medium">No leaf for node:</span> ensure node key is linked & healthy during epoch.</li>
            <li><span className="font-medium">Clock drift:</span> keep NTP synced to avoid quarantined receipts.</li>
          </ul>
        </div>
      </section>

      {/* SECURITY & SLASHING */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Security notes</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Aggregator verifies gateway/provider signatures before constructing the tree.</li>
            <li>Epoch poster is a multisig; meta includes ρ source & clamp flag for transparency.</li>
            <li>Slashing hooks let the network quarantine/zero a leaf for fraud, or slash stake if present.</li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <a
            href="/docs/onchain/staking-slashing"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Next: Staking & Slashing
          </a>
          <a
            href="/docs/onchain/governance-roadmap"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Governance Roadmap
          </a>
        </div>
      </section>
    </main>
  );
}
