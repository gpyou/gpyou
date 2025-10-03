// app/about/page.tsx
import Link from "next/link";
import type { CSSProperties } from "react";

type CSSVars = {
  "--c-copper": string;
  "--c-verdigris": string;
  "--c-slate": string;
};

const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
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

export default function AboutPage() {
  const rootStyle: CSSProperties & CSSVars = {
    "--c-copper": BRAND.colors.copper,
    "--c-verdigris": BRAND.colors.verdigris,
    "--c-slate": BRAND.colors.slate,
  };

  const Pill = ({ children }: { children: React.ReactNode }) => (
    <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-neutral-300"
      style={{ borderColor: "var(--c-slate)" }}>
      {children}
    </span>
  );

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100" style={rootStyle}>
      {/* HERO */}
      <section className="px-6 py-14 md:py-20">
        <div className="mx-auto max-w-5xl text-center">
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
            Private, affordable AI that just works.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-neutral-300">
            GPYou is a simple AI API that plugs in like OpenAI—only it’s privacy-first and fairly priced.
            Under the hood is a global community of GPU providers. You don’t have to think about any of that.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Pill>OpenAI-compatible</Pill>
            <Pill>Privacy by default</Pill>
            <Pill>Pay-as-you-go</Pill>
            <Pill>Signed usage receipts</Pill>
          </div>
        </div>
      </section>

      {/* WHAT WE DO */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["A drop-in endpoint", "Change one base URL and keep your same client libraries and workflows."],
            ["Lower, predictable costs", "You only pay for the text you send and receive—no subscriptions, no surprises."],
            ["Private by default", "We don’t keep your prompts unless you opt-in. Your data stays yours."],
            ["Global by design", "We route to healthy, nearby GPUs for snappy responses and steady uptime."],
            ["Real transparency", "Every request has a signed receipt you can export to CSV/JSON anytime."],
            ["Aligned incentives", "People who share GPUs earn for good service. Everyone wins."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
              <p className="mt-2 text-neutral-300">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* HOW IT WORKS (customer-friendly) */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold">How it works</h2>
              <ol className="mt-4 space-y-4 text-neutral-300">
                <li><span className="font-medium text-neutral-100">1) Plug in.</span> Swap your OpenAI base URL for <span className="font-mono">{BRAND.apiBase}/v1</span>, keep your same code.</li>
                <li><span className="font-medium text-neutral-100">2) We route.</span> Our scheduler sends your request to a nearby, healthy GPU with the right model ready to go.</li>
                <li><span className="font-medium text-neutral-100">3) You get results.</span> Responses stream back in real time. Each request generates a signed receipt for clear billing.</li>
              </ol>
              <p className="mt-4 text-xs text-neutral-500">
                For the curious: the gateway counts prompt/output tokens, emits signed receipts, and aggregates them for weekly payouts to providers. You can always export your receipts.
              </p>
              <div className="mt-6 flex gap-3">
                <Link href="/docs/quickstart" className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40">Quickstart</Link>
                <Link href="/status" className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40">Status</Link>
              </div>
            </div>

            {/* Tiny system sketch (friendly, non-technical) */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm text-neutral-400">System at a glance</div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center text-xs">
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="font-medium">Your App</div>
                  <div className="mt-1 text-neutral-400">POST /v1/chat…</div>
                </div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="font-medium">GPYou API</div>
                  <div className="mt-1 text-neutral-400">secure, streaming</div>
                </div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="font-medium">Nearest GPU</div>
                  <div className="mt-1 text-neutral-400">returns tokens</div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-center text-xs">
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="font-medium">Receipts</div>
                  <div className="mt-1 text-neutral-400">export anytime</div>
                </div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="font-medium">Weekly payouts</div>
                  <div className="mt-1 text-neutral-400">providers earn</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PROOF & TRUST */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["Signed usage receipts", "Every request has a tamper-evident record. Download as CSV/JSON and reconcile with invoices."],
            ["Privacy by default", "We don’t store your prompts or outputs unless you opt-in for debugging."],
            ["Transparent network", "Public status and a roadmap you can follow. Clear economics for providers."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
              <p className="mt-2 text-neutral-300">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* GPY TOKEN (plain-English) */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">The GPY token, in one minute</h2>
          <div className="mt-3 grid gap-6 md:grid-cols-2">
            <div className="text-neutral-300">
              GPY rewards the people who provide GPUs and helps align the network as it grows. Providers earn
              GPY based on the work they do, with small boosts for great uptime and reliability.
            </div>
            <ul className="list-disc space-y-2 pl-5 text-neutral-300">
              <li>GPY is earned for serving tokens; quality and uptime can increase earnings.</li>
              <li>Commercial customers pay in USD; on-chain rewards happen weekly.</li>
              <li>Clear guardrails: signed receipts → weekly Merkle payout proofs.</li>
            </ul>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Legal note: GPYou will not conduct public sales of GPY in the U.S. Any fundraising, if pursued, follows
            applicable exemptions and filings.
          </p>
          <Link href="/docs/onchain/gpy-token" className="mt-4 inline-block text-sm underline underline-offset-4" style={{ color: "var(--c-verdigris)" }}>
            Read the litepaper →
          </Link>
        </div>
      </section>

      {/* ROADMAP (high level) */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Roadmap</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[
              ["Private Beta", "OpenAI-compatible endpoints, dashboard v1, status page, design partners."],
              ["Public Beta", "Regional routing, reliability hardening, public Playground, first case study."],
              ["GA", "Upload your own models, discounts & reserved capacity, weekly on-chain payouts."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
                <div className="text-sm text-neutral-400">{t}</div>
                <div className="mt-1 text-neutral-200">{d}</div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-neutral-500">
            We publish progress notes in Changelog and measure ourselves against clear SLOs and acceptance criteria.
          </p>
          <div className="mt-4 flex gap-3">
            <Link href="/changelog" className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40">Changelog</Link>
            <Link href="/status" className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40">Status</Link>
          </div>
        </div>
      </section>

      {/* PRINCIPLES */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-semibold">Our principles</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            {[
              ["Simplicity wins", "Great AI should feel like flipping a switch, not learning a new stack."],
              ["Privacy first", "Your prompts are your business. Logs are off by default; opt-in if you want them."],
              ["Fair economics", "Providers get a fixed share of revenue and quality bonuses. It keeps the network healthy."],
              ["Open ecosystem", "We track what’s performing in the open-source community and keep our catalog fresh."],
              ["Transparency", "Receipts, status, and clear terms—so you can trust what you’re paying for."],
              ["Respect", "Straightforward docs, fast support, and honest communication."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
                <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
                <p className="mt-2 text-neutral-300">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <h3 className="text-2xl font-semibold">Ready to try {BRAND.short}?</h3>
          <p className="mt-3 text-neutral-300">
            Get an API key, open the Playground, and switch your base URL to{" "}
            <span className="font-mono">{BRAND.apiBase}/v1</span>.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link href="/auth/login" className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95">
              Get API Key
            </Link>
            <Link href="/playground" className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40">
              Try the Playground
            </Link>
          </div>
        </div>
      </section>

    </main>
  );
}
