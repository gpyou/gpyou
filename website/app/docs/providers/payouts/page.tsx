// app/docs/providers/payouts/page.tsx

import Link from "next/link";
import { forModel } from "@/lib/pricing";

export default async function ProvidersPayoutsPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
    Cout: nano.usd_per_1k_output * 1000,
  };
  return (
    <main>
      {/* Header */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Provider payouts
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Providers earn <span className="font-medium">GPY</span> based on
            verifiable work (tokens served). Every request generates a signed
            usage receipt; weekly, receipts roll up into a Merkle tree posted on-chain.
            You claim your GPY with a proof — one transaction per epoch.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-xs uppercase tracking-wide text-neutral-400">
                Cadence
              </div>
              <div className="text-sm font-medium">Weekly epochs</div>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-xs uppercase tracking-wide text-neutral-400">
                Basis
              </div>
              <div className="text-sm font-medium">Prompt + output tokens</div>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-xs uppercase tracking-wide text-neutral-400">
                Payout share
              </div>
              <div className="text-sm font-medium">60% of customer revenue</div>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-xs uppercase tracking-wide text-neutral-400">
                Oracle
              </div>
              <div className="text-sm font-medium">USD → GPY (ρ<sub>e</sub>) with clamp</div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs/providers/overview"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Provider overview
            </Link>
            <Link
              href="/docs/onchain/merkle-payouts"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              How Merkle payouts work
            </Link>
            <Link
              href="/docs/onchain/gpy-token"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              GPY token (on-chain)
            </Link>
          </div>
        </div>
      </section>

      {/* How earnings are computed */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            How your earnings are computed
          </h2>
          <p className="mt-2 text-neutral-300">
            Each completed request yields a signed receipt. We price usage in USD by
            model tier, then apply a small quality multiplier and convert to GPY using
            the epoch oracle ρ<sub>e</sub>.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`// Per-receipt USD
receipt_usd =
  (prompt_tokens / 1_000_000) * Cin_usd_per_M
+ (output_tokens  / 1_000_000) * Cout_usd_per_M;

// QoS multiplier (bounded)
qos = clamp(score, QOS_MIN=0.90, QOS_MAX=1.10);

// Provider's epoch USD (after revenue share)
epoch_usd = SUM(receipt_usd * qos) * PAYOUT_SHARE;  // PAYOUT_SHARE = 0.60

// Convert to GPY with the oracle (with clamp across epochs)
gpy = epoch_usd / rho_e_usd_per_gpy;  // e.g., ρ_e = $0.50 / GPY`}</pre>

          <div className="mt-3 grid gap-3 md:grid-cols-3 text-sm">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">Reference prices</div>
              <pre className="mt-1 overflow-x-auto">{`Nano:  Cin $0.15 /M   Cout $1.20 /M
Small: Cin $0.30 /M   Cout $2.40 /M
Large: Cin $0.75 /M   Cout $6.00 /M`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">QoS inputs</div>
              <ul className="mt-1 list-disc pl-5 text-neutral-300">
                <li>Uptime window coverage</li>
                <li>Error rate</li>
                <li>p95 latency bands</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">Oracle guardrails</div>
              <ul className="mt-1 list-disc pl-5 text-neutral-300">
                <li>Bootstrap peg ρ₀ during illiquid phases</li>
                <li>TWAP/VWAP once liquid</li>
                <li>±10% clamp epoch-to-epoch</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Receipts */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Signed receipts
            </h2>
            <p className="mt-2 text-neutral-300">
              The gateway and your node co-sign each usage record. These receipts are the
              ground truth for payouts and can be audited in your dashboard.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "model_tier": "Nano|Small|Large",
  "prompt_tokens": 412,
  "output_tokens": 1024,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} },
  "status": "ok",
  "ts_start": 1724551001,
  "ts_end": 1724551002,
  "gateway_sig": "0x…",
  "provider_sig": "0x…"
}`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              Keep your host clock synced (chrony/NTP) to avoid out-of-order timestamps.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Viewing receipts locally
            </h2>
            <p className="mt-2 text-neutral-300">
              You can tail logs and inspect recent receipt summaries from the container.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`docker logs -f gpy-provider
# optional: shell into the container (read-only)
docker exec -it gpy-provider /bin/sh
# (paths subject to change) cat /var/lib/gpyou/state/receipts.jsonl`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              Exact paths and tooling may evolve; see release notes in the dashboard.
            </p>
          </div>
        </div>
      </section>

      {/* Weekly Merkle → Claim */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Weekly Merkle roots &amp; claiming
          </h2>
          <ol className="mt-3 list-decimal space-y-3 pl-5 text-neutral-300">
            <li>
              <span className="font-medium">Epoch close:</span> receipts finalized and
              aggregated; the network posts an <span className="font-mono">EpochMetadata</span>{" "}
              with <span className="font-mono">merkle_root</span>, <span className="font-mono">ρ_e</span>, and totals.
            </li>
            <li>
              <span className="font-medium">Leaf for each provider:</span> includes your
              address, epoch, GPY amount, and receipt count.
            </li>
            <li>
              <span className="font-medium">Claim:</span> submit a Merkle proof from your
              dashboard or CLI. Claims are idempotent; double-claims are rejected on-chain.
            </li>
          </ol>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Leaf (example)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "provider": "0xProviderAddr",
  "gpy": "246.90",
  "usd_total": "123.45",
  "receipt_count": 987,
  "hash": "0xleafHash"
}`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Claim (conceptual ABI)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`function claim(
  uint256 epoch,
  address provider,
  uint256 amount,          // GPY (18 decimals)
  bytes32[] calldata proof
) external;`}</pre>
            </div>
          </div>

          <p className="mt-3 text-sm text-neutral-400">
            If you prefer to self-custody without the dashboard, export your proof and
            submit directly via a minimal dapp or scripts. See{" "}
            <Link className="underline" href="/docs/onchain/merkle-payouts">
              Merkle payouts
            </Link>
            .
          </p>
        </div>
      </section>

      {/* Example calculation */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Example: one week on “Small” tier
          </h2>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`prompt_tokens = 1.2M   output_tokens = 3.6M
Cin_small = $0.30/M     Cout_small = $2.40/M
qos = 1.02              payout_share = 0.60
rho_e = $0.50 / GPY

receipt_usd = (1.2 * 0.30) + (3.6 * 2.40) = $8.64
epoch_usd = $8.64 * 1.02 * 0.60 = $5.29
gpy = $5.29 / 0.50 = 10.58 GPY`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            Example only; real jobs vary by model, context length, and QoS.
          </p>
        </div>
      </section>

      {/* Payout address & gas */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Payout address
            </h2>
            <p className="mt-2 text-neutral-300">
              Set your payout wallet in the Provider Dashboard during onboarding (or in
              Settings → Payouts). Claims can only be made to the registered provider
              address for the epoch.
            </p>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Use a standard EVM wallet you control (hardware recommended).</li>
              <li>If you rotate wallets, changes apply to future epochs.</li>
              <li>Never share seed phrases or private keys.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Gas &amp; batching
            </h2>
            <p className="mt-2 text-neutral-300">
              You pay network gas to claim. To reduce fees, you can batch multiple epochs
              (when supported) or claim less frequently. Your claimable GPY never expires
              within the published claim window.
            </p>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Claim window: announced per epoch in metadata.</li>
              <li>Batch claim (optional): combines multiple epochs into one tx.</li>
              <li>Failed claims: usually a bad proof or wrong address.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Troubleshooting */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 md:col-span-2">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Troubleshooting payout issues
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>
                <span className="font-medium">Amount looks low:</span> check the QoS
                panel in your dashboard and verify your model tier/time window.
              </li>
              <li>
                <span className="font-medium">“Invalid proof” on claim:</span> re-export
                the proof for that epoch and confirm the payout address matches.
              </li>
              <li>
                <span className="font-medium">No leaf for my node:</span> ensure your
                Node Key was linked to your account and the node passed health checks.
              </li>
              <li>
                <span className="font-medium">Chain tx reverted:</span> verify gas,
                nonce, and that you haven’t already claimed.
              </li>
              <li>
                <span className="font-medium">Clock drift problems:</span> sync NTP;
                badly skewed clocks can quarantine receipts until corrected.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Getting help
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>
                Check <Link className="underline" href="/status">Status</Link> for incidents.
              </li>
              <li>
                See <Link className="underline" href="/docs/providers/troubleshooting">Troubleshooting</Link> for node issues.
              </li>
              <li>
                Open a ticket from your dashboard with the affected epoch &amp; receipts.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Compliance blurb */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Compliance snapshot (U.S.)
          </h2>
          <p className="mt-2 text-neutral-300">
            Customer billing is in USD credits; GPY is earned for verifiable work
            and claimed by providers on-chain. No U.S. public sales of GPY. If you
            operate as a business, consult your tax advisor about record-keeping and
            revenue recognition in your jurisdiction.
          </p>
        </div>
      </section>

      {/* Next steps */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <div className="grid gap-6 md:grid-cols-3">
            <Link
              href="/docs/providers/reputation-quality"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Reputation &amp; quality
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                How scoring influences the small QoS multiplier on payouts.
              </p>
            </Link>

            <Link
              href="/docs/onchain/merkle-payouts"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Merkle payouts
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Deep dive into roots, leaves, proofs, and claim windows.
              </p>
            </Link>

            <Link
              href="/docs/onchain/emissions"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Emissions &amp; oracle
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Epoch oracle ρ<sub>e</sub>, clamps, and allocation policy.
              </p>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
