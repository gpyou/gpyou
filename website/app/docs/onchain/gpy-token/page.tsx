// app/docs/onchain/gpy-token/page.tsx

import Link from "next/link";
import type { CSSProperties } from "react";
import { forModel } from "@/lib/pricing";
export const dynamic = "force-dynamic";

type CSSVars = CSSProperties & {
  "--c-copper"?: string;
  "--c-verdigris"?: string;
  "--c-slate"?: string;
};

const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
  token: "GPY",
  domain: "gpynet.com",
  url: "https://gpynet.com",
  apiBase: "https://api.gpynet.com",
  colors: {
    carbon: "#0B0C0E",
    slate: "#1F2428",
    copper: "#B87333",
    verdigris: "#2F6F6E",
  },
} as const;

function Callout({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-xl border bg-neutral-900/40 p-4"
      style={{ borderColor: "var(--c-slate)" }}
    >
      <div
        className="mb-1 text-sm font-semibold uppercase tracking-wide"
        style={{ color: "var(--c-verdigris)" }}
      >
        {title}
      </div>
      <div className="text-sm text-neutral-300">{children}</div>
    </div>
  );
}

export default async function DocsGpyTokenPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
    Cout: nano.usd_per_1k_output * 1000,
  };
  const rootStyle: CSSVars = {
    "--c-copper": BRAND.colors.copper,
    "--c-verdigris": BRAND.colors.verdigris,
    "--c-slate": BRAND.colors.slate,
  };

  return (
    <main
      className="min-h-screen bg-[var(--c-carbon)] text-neutral-100"
      style={rootStyle}
    >

      {/* Body */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-6xl">
          {/* Content */}
          <article className="prose prose-invert max-w-none">
            {/* Overview */}
            <div id="overview" className="scroll-mt-24">
              <h1 className="mb-2 text-3xl font-semibold">
                GPY Token — Technical Notes
              </h1>
              <p className="text-neutral-300">
                <span className="font-medium">GPY</span> is the work-and-rewards
                token of {BRAND.name}. Providers earn it for serving real user
                requests on the network. Every job generates a signed usage
                receipt; those receipts roll up weekly into a Merkle root used
                for on-chain claims.
              </p>
              <Callout title="What this page is">
                Implementation guidance for builders and auditors: formats,
                parameters, and settlement flow. For a plain-English intro, see
                the <Link className="underline" href="/token">Token page</Link>.
              </Callout>
            </div>

            {/* Supply & Allocation */}
            <div id="supply" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">Supply & Allocation</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-300">
                <li>
                  <span className="font-medium">Fixed supply:</span>{" "}
                  1,000,000,000 GPY.
                </li>
                <li>
                  <span className="font-medium">Provider Rewards (50%):</span>{" "}
                  weekly, usage-based emissions.
                </li>
                <li>
                  <span className="font-medium">
                    Founders & Core (20%):
                  </span>{" "}
                  12-month cliff, then 36-month linear vesting.
                </li>
                <li>
                  <span className="font-medium">Ecosystem & Grants (10%):</span>{" "}
                  time-vested 12–24 months.
                </li>
                <li>
                  <span className="font-medium">
                    User Growth & Usage Rebates (10%).
                  </span>
                </li>
                <li>
                  <span className="font-medium">Treasury (7.5%)</span>{" "}
                  policy-gated; <span className="font-medium">Reg D pool (2.5%)</span>{" "}
                  for accredited-only runway.
                </li>
              </ul>
              <p className="mt-2 text-xs text-neutral-500">
                Compliance snapshot (U.S.): no public sales of GPY in the U.S.;
                any fundraising, if used, follows Rule 506(c), KYC/AML and
                lockups.
              </p>
            </div>

            {/* How Providers Earn GPY */}
            <div id="earn" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">How Providers Earn GPY</h2>
              <p className="text-neutral-300">
                Earnings per epoch are proportional to verified work: prompt and
                output tokens served × model-tier base rates, adjusted by QoS
                multipliers (uptime, error rate, latency bands). Signed receipts
                are the ground truth for totals; see the next section for exact
                fields.
              </p>
            </div>

            {/* Signed Receipts → Weekly Payouts */}
            <div id="receipts" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">
                Signed Receipts → Weekly Payouts
              </h2>
              <p className="text-neutral-300">
                Each request produces a tamper-evident receipt signed by the
                gateway and provider. Weekly, receipts aggregate into a Merkle
                tree; the root is posted on-chain and providers claim with a
                Merkle proof.
              </p>

              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm text-neutral-400">
                    Receipt schema (JSON)
                  </div>
                  <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "customer_id": "acct_123",
  "model_tier": "Nano|Small|Large",
  "prompt_tokens": 412,
  "output_tokens": 1024,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} }, // USD / 1M tokens
  "ts_start": 1724551001,
  "ts_end": 1724551002,
  "status": "ok",
  "gateway_sig": "0x…",
  "provider_sig": "0x…"
}`}</pre>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm text-neutral-400">
                    Merkle leaf (per provider)
                  </div>
                  <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "provider": "0xProviderAddr",
  "usd_total": "123.45",      // after QoS
  "rho_usd_per_gpy": "0.50",  // oracle ρ_e
  "gpy": "246.90",            // usd_total / rho
  "receipt_count": 987,
  "hash": "0xleafHash"
}`}</pre>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm text-neutral-400">
                  On-chain epoch metadata
                </div>
                <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "epoch": 121,
  "merkle_root": "0xroot",
  "rho_usd_per_gpy": "0.50",
  "rho_source": "internal_peg|vwap_twap",
  "rho_change_clamped": true,
  "payout_share": "0.60",
  "qos_bounds": { "min": 0.90, "max": 1.10 },
  "total_gpy": "1_234_567.89",
  "claim_window_ends": 1725155800
}`}</pre>
              </div>
            </div>

            {/* Oracle */}
            <div id="oracle" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">USD↔GPY Oracle & Guardrails</h2>
              <p className="text-neutral-300">
                The oracle <span className="font-mono">ρ_e</span> converts
                USD-denominated earnings into GPY. Early on, when there’s little
                liquidity, we use an internal peg; once markets exist, we switch
                to a VWAP/TWAP with a clamp.
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-300">
                <li>
                  <span className="font-medium">Bootstrap:</span> internal peg{" "}
                  <span className="font-mono">ρ₀ = $0.50 / GPY</span>.
                </li>
                <li>
                  <span className="font-medium">Market mode:</span> 7-day TWAP
                  across major venues (volume-weighted).
                </li>
                <li>
                  <span className="font-medium">Clamp:</span> ±10% change vs
                  prior epoch to avoid whipsaw payouts.
                </li>
                <li>
                  <span className="font-medium">Transparency:</span> source,
                  value and clamp flag recorded on-chain.
                </li>
              </ul>
            </div>

            {/* Pricing constants */}
            <div id="pricing" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">
                Pricing Constants (reference)
              </h2>
              <p className="text-neutral-300">
                We keep customer pricing simple and pay providers a fixed share
                of revenue. Below is the launch baseline.
              </p>
              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm text-neutral-400">
                  Price table (USD per 1M tokens)
                </div>
                <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "Nano":  { "input": 0.15, "output": 1.20 },
  "Small": { "input": 0.30, "output": 2.40 },
  "Large": { "input": 0.75, "output": 6.00 },
  "PAYOUT_SHARE": 0.60,
  "QOS_MIN": 0.90,
  "QOS_MAX": 1.10
}`}</pre>
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                NOTE: Customers fund USD credits via Stripe. Credits are not
                GPY. This keeps billing compliant and simple.
              </p>
            </div>

            {/* Sponsored Compute */}
            <div id="sponsored" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">Sponsored Compute</h2>
              <p className="text-neutral-300">
                During promos and early adoption, the network can subsidize user
                jobs. Providers are paid at the same list prices as regular
                jobs; payouts are emitted from the Work Rewards pool using the
                epoch oracle.
              </p>
            </div>

            {/* Claiming, Vesting & Locks */}
            <div id="claim" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">Claiming, Vesting & Locks</h2>
              <p className="text-neutral-300">
                Providers claim weekly with a Merkle proof to the payout
                contract. Any vesting/lock parameters for particular allocations
                are enforced on-chain; operational claims for work remain
                liquid.
              </p>
            </div>

            {/* Glossary */}
            <div id="glossary" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">Glossary</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-300">
                <li>
                  <span className="font-medium">ρ₀ / ρ_e:</span> bootstrap peg /
                  effective oracle USD-per-GPY.
                </li>
                <li>
                  <span className="font-medium">QoS:</span> quality-of-service
                  multipliers for uptime, errors, latency.
                </li>
                <li>
                  <span className="font-medium">Epoch:</span> weekly settlement
                  period for receipts → payouts.
                </li>
              </ul>
            </div>

            {/* FAQ (short) */}
            <div id="faq" className="mt-10 scroll-mt-24">
              <h2 className="text-2xl font-semibold">FAQ</h2>
              <div className="mt-4 space-y-4 text-neutral-300">
                <div>
                  <div className="font-medium">
                    Do commercial customers pay with GPY?
                  </div>
                  <p className="mt-1 text-neutral-400">
                    No. They pay USD for Compute Credits; GPY is earned by
                    providers for verifiable work and claimed weekly.
                  </p>
                </div>
                <div>
                  <div className="font-medium">
                    Can payouts change a lot week to week?
                  </div>
                  <p className="mt-1 text-neutral-400">
                    The oracle uses TWAP/VWAP with ±10% clamps to dampen
                    volatility across epochs.
                  </p>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>
    </main>
  );
}
