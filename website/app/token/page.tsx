// app/token/page.tsx
import Link from "next/link";
import type { CSSProperties } from "react";

const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
  token: "GPY",
  domain: "gpynet.com",
  colors: {
    carbon: "#0B0C0E",
    slate: "#1F2428",
    smoke: "#F3F4F6",
    copper: "#B87333",
    copperAged: "#8D5524",
    verdigris: "#2F6F6E",
  },
} as const;

type CSSVars = CSSProperties & {
  "--c-copper"?: string;
  "--c-verdigris"?: string;
  "--c-slate"?: string;
};

export default function TokenPage() {
  const rootStyle: CSSVars = {
    "--c-copper": BRAND.colors.copper,
    "--c-verdigris": BRAND.colors.verdigris,
    "--c-slate": BRAND.colors.slate,
  };

  const allocation = [
    {
      name: "Provider Rewards",
      pct: 50,
      blurb:
        "Weekly rewards for verifiable work that powers the network. Based on signed usage receipts and quality.",
    },
    {
      name: "Founders & Core Contributors",
      pct: 20,
      blurb: "12-month cliff, then 36-month linear vesting.",
    },
    { name: "Ecosystem & Grants", pct: 10, blurb: "Time-vested grants (12–24 months) to grow the ecosystem." },
    { name: "User Growth & Usage Rebates", pct: 10, blurb: "Usage-tied rebates to stimulate real demand." },
    { name: "Treasury Reserve (non-selling)", pct: 7.5, blurb: "Policy-gated reserve for stability and initiatives." },
    { name: "Reg D Runway Pool (accredited only)", pct: 2.5, blurb: "Rule 506(c); KYC/AML; lockups; Form D." },
  ];

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100" style={rootStyle}>
      {/* HERO */}
      <section className="px-6 pt-16 pb-10 md:pt-24">
        <div className="mx-auto max-w-5xl text-center">
          <span
            className="inline-block rounded-full border px-3 py-1 text-xs text-neutral-300"
            style={{ borderColor: "var(--c-slate)" }}
          >
            {BRAND.token} Token
          </span>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-6xl">
            The work & rewards layer of {BRAND.name}.
          </h1>
          <p className="mx-auto mt-4 max-w-3xl text-lg text-neutral-300">
            {BRAND.token} keeps the network honest and humming. Providers earn it for serving real requests. Builders and
            users benefit through clear incentives, usage-tied rebates, and transparent on-chain claims.
          </p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <Link
              href="/providers/join"
              className="rounded-xl px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
              style={{ backgroundColor: "var(--c-copper)" }}
            >
              Earn {BRAND.token} as a Provider
            </Link>
            <Link
              href="/docs/onchain/gpy-token"
              className="rounded-xl border px-5 py-3 text-sm hover:bg-neutral-900/40"
              style={{ borderColor: "var(--c-slate)" }}
            >
              Read the token docs
            </Link>
          </div>
        </div>
      </section>

      {/* AT A GLANCE */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {[
            ["Fixed supply", "1,000,000,000 GPY"],
            ["Primary role", "Reward verifiable work & govern risk parameters"],
            ["Payout cadence", "Weekly, on-chain claims from a Merkle root"],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border bg-neutral-900/40 p-5" style={{ borderColor: "var(--c-slate)" }}>
              <div className="text-sm uppercase tracking-wide text-neutral-400">{t}</div>
              <div className="mt-1 text-xl font-semibold text-neutral-50">{d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* WHY GPY */}
      <section className="px-6 py-8 md:py-12">
        <div className="mx-auto max-w-5xl rounded-2xl border bg-neutral-900/40 p-6" style={{ borderColor: "var(--c-slate)" }}>
          <h2 className="text-2xl font-semibold">Why a token?</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[
              ["Aligns incentives", "Good service gets rewarded. Providers with strong uptime and reliability earn more."],
              ["Transparent & fair", "Every job produces a signed receipt. Payouts are computed from those receipts."],
              ["Grows the pie", "Usage-tied rebates and grants help new apps launch and scale on the network."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl border bg-neutral-950 p-4" style={{ borderColor: "var(--c-slate)" }}>
                <div className="text-base font-medium" style={{ color: "var(--c-verdigris)" }}>
                  {t}
                </div>
                <p className="mt-1 text-neutral-300">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ALLOCATION */}
      <section className="px-6 py-12" id="allocation">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Allocation (fixed 1,000,000,000 {BRAND.token})</h2>
          <p className="mt-2 text-neutral-300">
            A U.S.-compliant split designed to reward real work, grow the ecosystem responsibly, and keep governance
            practical.
          </p>

          <div className="mt-6 grid gap-4">
            {allocation.map((row) => (
              <div key={row.name} className="rounded-2xl border bg-neutral-900/40 p-4" style={{ borderColor: "var(--c-slate)" }}>
                <div className="flex items-center justify-between gap-4">
                  <div className="text-base font-semibold">{row.name}</div>
                  <div className="text-sm tabular-nums" style={{ color: "var(--c-verdigris)" }}>
                    {row.pct}%
                  </div>
                </div>
                {/* progress bar */}
                <div className="mt-2 h-2 w-full rounded-full bg-neutral-800">
                  <div
                    className="h-2 rounded-full"
                    style={{
                      width: `${(row.pct / 100) * 100}%`,
                      background: "linear-gradient(90deg, var(--c-copper), var(--c-verdigris))",
                    }}
                  />
                </div>
                <p className="mt-2 text-sm text-neutral-300">{row.blurb}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-300">
            Vesting overview: Founders/Core (12-month cliff → 36-month linear). Grants (12–24 months). Full details in{" "}
            <Link href="/docs/onchain/gpy-token" className="underline underline-offset-4">
              token docs
            </Link>
            .
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="px-6 py-12" id="how-it-works">
        <div className="mx-auto max-w-5xl grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border bg-neutral-900/40 p-6" style={{ borderColor: "var(--c-slate)" }}>
            <h3 className="text-xl font-semibold">Earning {BRAND.token}</h3>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-neutral-300">
              <li>Providers run the node and serve real user requests.</li>
              <li>Each request produces a signed usage receipt (tokens used, timings).</li>
              <li>Receipts aggregate weekly into a Merkle root; providers claim {BRAND.token} on-chain.</li>
            </ol>
            <Link
              href="/providers/join"
              className="mt-4 inline-block rounded-xl px-4 py-2 text-sm font-medium text-neutral-900 hover:brightness-95"
              style={{ backgroundColor: "var(--c-copper)" }}
            >
              Become a Provider
            </Link>
          </div>

          <div className="rounded-2xl border bg-neutral-900/40 p-6" style={{ borderColor: "var(--c-slate)" }}>
            <h3 className="text-xl font-semibold">Using {BRAND.token}</h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Work rewards for providers (weekly claims).</li>
              <li>Usage-tied rebates and ecosystem grants (policy-gated).</li>
              <li>Governance of risk & policy parameters over time.</li>
            </ul>
            <Link
              href="/dashboard/receipts"
              className="mt-4 inline-block text-sm underline underline-offset-4"
              style={{ color: "var(--c-verdigris)" }}
            >
              View signed receipts →
            </Link>
          </div>
        </div>
      </section>

      {/* COMMERCE & COMPLIANCE */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-5xl grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border bg-neutral-900/40 p-6" style={{ borderColor: "var(--c-slate)" }}>
            <h3 className="text-xl font-semibold">How customers pay for compute</h3>
            <p className="mt-2 text-neutral-300">
              Customers buy USD credits via Stripe and spend them on API usage. Credits are not {BRAND.token}. This keeps
              billing simple and familiar.
            </p>
            <Link
              href="/pricing"
              className="mt-4 inline-block rounded-xl border px-4 py-2 text-sm hover:bg-neutral-900/40"
              style={{ borderColor: "var(--c-slate)" }}
            >
              See pricing
            </Link>
          </div>

          <div className="rounded-2xl border bg-neutral-900/40 p-6" style={{ borderColor: "var(--c-slate)" }}>
            <h3 className="text-xl font-semibold">Compliance snapshot (U.S.)</h3>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-neutral-300">
              <li>No public sales of {BRAND.token} in the U.S.</li>
              <li>If used, fundraising is limited to accredited investors (Rule 506(c)) with filings and lockups.</li>
              <li>Any public price discovery, if it occurs, is market-led by third parties.</li>
            </ul>
            <Link
              href="/legal/compliance"
              className="mt-4 inline-block text-sm underline underline-offset-4"
              style={{ color: "var(--c-verdigris)" }}
            >
              Read our compliance posture →
            </Link>
          </div>
        </div>
        <p className="mx-auto mt-6 max-w-5xl text-xs text-neutral-500">
          This page is informational and not an offer or solicitation. Nothing here is investment, legal, or tax advice.
        </p>
      </section>

      {/* CTA */}
      <section className="px-6 py-16">
        <div
          className="mx-auto max-w-3xl rounded-2xl border bg-neutral-900/40 p-8 text-center"
          style={{ borderColor: "var(--c-slate)" }}
        >
          <h3 className="text-2xl font-semibold">Help power a faster, fairer AI cloud</h3>
          <p className="mt-2 text-neutral-300">
            Join as a provider, or start building with our OpenAI-compatible API. Real work. Real rewards.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link
              href="/providers/join"
              className="rounded-xl px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
              style={{ backgroundColor: "var(--c-copper)" }}
            >
              Become a Provider
            </Link>
            <Link
              href="/docs/quickstart"
              className="rounded-xl border px-5 py-3 text-sm hover:bg-neutral-900/40"
              style={{ borderColor: "var(--c-slate)" }}
            >
              Quickstart for developers
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
