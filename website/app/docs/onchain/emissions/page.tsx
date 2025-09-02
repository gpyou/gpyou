export default function EmissionsPage() {
  const hero = {
    title: "Emissions — Weekly Work Rewards & Oracle Settlement",
    kicker: "On-chain module • Arbitrum",
    blurb:
      "GPY issuance to providers is computed weekly from signed usage receipts. " +
      "USD earnings (after QoS) are converted to GPY via an epoch oracle ρ and settled through a Merkle root.",
  };

  const pricingRef = {
    Nano: { input: 0.15, output: 1.20 },
    Small: { input: 0.30, output: 2.40 },
    Large: { input: 0.75, output: 6.00 },
    PAYOUT_SHARE: 0.60,
    QOS_MIN: 0.90,
    QOS_MAX: 1.10,
  };

  const oracle = {
    bootstrap: "ρ₀ = $0.50 / GPY",
    marketMode: "7-day TWAP/VWAP across major venues once liquid",
    clamp: "±10% versus prior epoch",
    transparency: "source, value, and clamp flag logged on-chain",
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
              href="/docs/onchain/merkle-payouts"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Merkle payouts
            </a>
          </div>
        </div>
      </section>

      {/* OVERVIEW */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {[
            ["Cadence", "Weekly epochs (Sun→Sun, UTC)"],
            ["Settlement", "Receipts → Merkle root → on-chain claims"],
            ["Scope", "Provider Rewards (50% of supply, usage-based)"],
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

      {/* HOW IT'S CALCULATED */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">How rewards are calculated</h2>
          <p className="mt-2 text-neutral-300">
            For each provider, we sum all signed receipts in the epoch, derive
            USD earnings by model-tier prices and apply QoS multipliers. The
            epoch oracle ρ converts the USD subtotal to GPY. Provider claims are
            verified by a Merkle proof against the epoch root.
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Reference prices</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`Nano:  Cin $${pricingRef.Nano.input.toFixed(2)} /M   Cout $${pricingRef.Nano.output.toFixed(2)} /M
Small: Cin $${pricingRef.Small.input.toFixed(2)} /M   Cout $${pricingRef.Small.output.toFixed(2)} /M
Large: Cin $${pricingRef.Large.input.toFixed(2)} /M   Cout $${pricingRef.Large.output.toFixed(2)} /M
PAYOUT_SHARE: ${pricingRef.PAYOUT_SHARE}
QOS_BOUNDS: [${pricingRef.QOS_MIN}, ${pricingRef.QOS_MAX}]`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Customers fund USD credits via Stripe. Credits are not GPY.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Oracle ρ (USD→GPY)</div>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li>Bootstrap: {oracle.bootstrap}</li>
                <li>Market mode: {oracle.marketMode}</li>
                <li>Clamp: {oracle.clamp}</li>
                <li>Transparency: {oracle.transparency}</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Pseudocode (epoch)</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`type Tier = "Nano" | "Small" | "Large";

function qosMultiplier(uptime: number, errorRate: number, p95ms: number): number {
  // banded; clamped to [QOS_MIN, QOS_MAX]
  // example only; see staking-slashing doc for exact bins
  let m = 1.0;
  if (uptime < 0.98) m -= 0.05;
  if (errorRate > 0.01) m -= 0.05;
  // add/subtract by latency bands...
  return Math.min(${pricingRef.QOS_MAX}, Math.max(${pricingRef.QOS_MIN}, m));
}

function usdForReceipt(tier: Tier, promptTokens: number, outputTokens: number): number {
  const Cin = { Nano: ${pricingRef.Nano.input}, Small: ${pricingRef.Small.input}, Large: ${pricingRef.Large.input} }[tier];
  const Cout = { Nano: ${pricingRef.Nano.output}, Small: ${pricingRef.Small.output}, Large: ${pricingRef.Large.output} }[tier];
  return (promptTokens / 1_000_000) * Cin + (outputTokens / 1_000_000) * Cout;
}

function providerEpochUSD(receipts: Receipt[], qos: QoS): number {
  const raw = receipts.reduce((s, r) => s + usdForReceipt(r.tier, r.prompt, r.output), 0);
  return raw * qosMultiplier(qos.uptime, qos.errorRate, qos.p95ms);
}

function settleEpoch(providerUSD: number, rhoUsdPerGpy: number): number {
  const revenueShare = providerUSD * ${pricingRef.PAYOUT_SHARE};
  return revenueShare / rhoUsdPerGpy; // GPY owed
}`}</pre>
          </div>
        </div>
      </section>

      {/* RECEIPTS → MERKLE ROOT */}
      <section className="px-6 py-10">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-xl font-semibold">Signed receipts</h3>
            <p className="mt-2 text-neutral-300">
              The gateway and provider co-sign each usage record. Weekly, an
              aggregator rolls them into a provider leaf (USD subtotal, ρ,
              computed GPY). Leaves form a Merkle tree; the root is posted
              on-chain.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "provider": "0xProvider",
  "usd_total": "123.45",        // after QoS
  "rho_usd_per_gpy": "0.50",    // oracle ρ
  "gpy": "246.90",              // usd_total / ρ * payout share
  "receipt_count": 987,
  "hash": "0xleafHash"
}`}</pre>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-xl font-semibold">Claiming</h3>
            <p className="mt-2 text-neutral-300">
              Providers call <span className="font-mono">claim(epoch, amount, proof)</span>.
              The contract verifies the proof against <span className="font-mono">merkleRoot[epoch]</span>,
              checks the claim window, and transfers GPY.
            </p>
            <ul className="mt-3 list-disc pl-5 text-neutral-300">
              <li>Claim window: 90 days</li>
              <li>Duplicate-claim and over-claim protection</li>
              <li>On-chain metadata: ρ source, clamp flag, total GPY, payout share</li>
            </ul>
            <a
              href="/docs/onchain/merkle-payouts"
              className="mt-3 inline-block text-sm underline underline-offset-4"
            >
              Read the Merkle payouts spec →
            </a>
          </div>
        </div>
      </section>

      {/* SPONSORED COMPUTE & REBATES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Sponsored Compute & Usage Rebates</h2>
          <p className="mt-2 text-neutral-300">
            During promos, the network can sponsor user jobs: providers are paid
            at list prices and rewards are emitted from the Work Rewards pool.
            Separately, usage-tied rebates draw from the User Growth bucket and
            are granted only against paid usage.
          </p>
          <ul className="mt-3 list-disc pl-5 text-neutral-300">
            <li>Sponsored Compute: epoch-level caps and decay schedule</li>
            <li>Rebates: strictly “use-it-to-earn-it” (no hype airdrops)</li>
          </ul>
        </div>
      </section>

      {/* COMPLIANCE NOTE */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Compliance snapshot (U.S.)</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>All customer revenue flows in USD credits (Stripe), not GPY.</li>
            <li>Provider rewards are service compensation; U.S. payees get 1099-NEC as applicable.</li>
            <li>No issuer public token sales; Reg D 506(c) pool for accredited runway only.</li>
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
