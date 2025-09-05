"use client";

import { useEffect, useMemo, useState } from "react";
import { usePricingClient } from "@/lib/pricing.client";

type TierKey = "Nano" | "Small" | "Large";

const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
  site: "https://gpynet.com",
  apiBase: "https://api.gpynet.com",
};

// Launch pricing — pay-as-you-go, no subscriptions
type TierRates = { inUSDper1M: number; outUSDper1M: number; tagline: string; badge?: string };

// Friendly presets for reply length → approximate output tokens per message
const LENGTHS = [
  { key: "short",  label: "Short (~200 words)",  outTok: 250 },
  { key: "medium", label: "Medium (~500 words)", outTok: 600 },
  { key: "long",   label: "Long (~1,000 words)", outTok: 1200 },
] as const;

function normalizeTier(v: string | null): TierKey | null {
  if (!v) return null;
  const s = v.toLowerCase();
  if (s === "nano") return "Nano";
  if (s === "small") return "Small";
  if (s === "large") return "Large";
  return null;
}

export default function PricingPage() {
  const { loading, forModel } = usePricingClient();
  const [tier, setTier] = useState<TierKey>("Nano");
  const [messages, setMessages] = useState<number>(1000);
  const [lengthKey, setLengthKey] = useState<typeof LENGTHS[number]["key"]>("medium");

  // Read default tier from URL (?tier=Small) or hash (#tier=Large)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qTier = normalizeTier(params.get("tier"));
    const hMatch = window.location.hash.match(/tier=(\w+)/i);
    const hashTier = normalizeTier(hMatch?.[1] ?? null);
    const initial = qTier ?? hashTier;
    if (initial) setTier(initial);
  }, []);

  // Keep URL param in sync when tier changes (no reload)
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("tier", tier);
    window.history.replaceState({}, "", url.toString());
  }, [tier]);

  const length = LENGTHS.find((l) => l.key === lengthKey)!;

  const PRICE: Record<TierKey, TierRates> = useMemo(() => {
    const mk = (name: TierKey): TierRates => {
      const p = forModel(name.toLowerCase());
      return {
        inUSDper1M: p.usd_per_1k_prompt * 1000,
        outUSDper1M: p.usd_per_1k_output * 1000,
        tagline:
          name === "Nano"
            ? "Great quality for everyday chat & code"
            : name === "Small"
            ? "More headroom for bigger tasks"
            : "High-quality answers for demanding teams",
        badge: name === "Nano" ? "Best for most" : name === "Small" ? "Most popular" : undefined,
      };
    };
    return { Nano: mk("Nano"), Small: mk("Small"), Large: mk("Large") } as const;
  }, [forModel]);

  // Marketing-friendly estimator (no jargon)
  // Assume replies are ~75% of tokens (typical chat), so input ≈ output / 3.
  const estimate = useMemo(() => {
    const outTokens = messages * length.outTok;               // total monthly output tokens
    const inTokens = Math.round(outTokens / 3);               // total monthly input tokens
    const { inUSDper1M, outUSDper1M } = PRICE[tier];

    const costUSD =
      (inTokens / 1_000_000) * inUSDper1M +
      (outTokens / 1_000_000) * outUSDper1M;

    // Rough “how much writing is that?” for non-technical users:
    // ~750 words per 1,000 tokens (very approximate).
    const approxWords = Math.round((outTokens + inTokens) * 0.75);

    return { inTokens, outTokens, costUSD, approxWords };
  }, [tier, messages, length]);

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Hero */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-5xl text-center">
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
            Simple, pay-as-you-go pricing
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-neutral-300">
            No monthly plans. You only pay for the AI you use. As you grow, your effective rate drops naturally.
          </p>

          {/* Tier segmented control */}
          <div className="mx-auto mt-6 inline-flex rounded-xl border border-neutral-800 bg-neutral-950 p-1">
            {(["Nano","Small","Large"] as TierKey[]).map((k) => {
              const active = tier === k;
              return (
                <button
                  key={k}
                  onClick={() => setTier(k)}
                  className={[
                    "px-4 py-2 text-sm rounded-lg transition",
                    active
                      ? "bg-[var(--c-copper)] text-neutral-900 font-medium"
                      : "text-neutral-300 hover:bg-neutral-900",
                  ].join(" ")}
                  aria-pressed={active}
                >
                  {k}
                </button>
              );
            })}
          </div>

        </div>
      </section>

      {/* Tier cards */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {!loading && (
            [
              ["Nano", PRICE.Nano.tagline] as const,
              ["Small", PRICE.Small.tagline] as const,
              ["Large", PRICE.Large.tagline] as const,
            ] satisfies ReadonlyArray<readonly [TierKey, string]>
          ).map(([k, blurb]) => {
            const p = PRICE[k];
            const isActive = tier === k;

            return (
              <button
                key={k}
                onClick={() => setTier(k)}
                className={[
                  "text-left rounded-2xl border p-6 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--c-copper)]",
                  isActive
                    ? "border-[var(--c-copper)] bg-neutral-900/60 shadow-[0_0_0_1px_theme(colors.copper)]"
                    : "border-neutral-800 bg-neutral-900/40 hover:bg-neutral-900/60",
                ].join(" ")}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>{k}</h3>
                  {p.badge && (
                    <span className="rounded-full border border-neutral-800 bg-neutral-950 px-2 py-1 text-[10px] uppercase tracking-wide text-neutral-300">
                      {p.badge}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-neutral-400">{blurb}</p>

                <div className="mt-5 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm text-neutral-300">Per 1M tokens</div>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded border border-neutral-800 bg-neutral-900 p-2">
                      <div className="text-neutral-400">Prompt</div>
                      <div className="mt-1 font-medium">${p.inUSDper1M.toFixed(2)}</div>
                    </div>
                    <div className="rounded border border-neutral-800 bg-neutral-900 p-2">
                      <div className="text-neutral-400">Reply</div>
                      <div className="mt-1 font-medium">${p.outUSDper1M.toFixed(2)}</div>
                    </div>
                  </div>
                </div>

                <ul className="mt-5 space-y-2 text-sm text-neutral-300">
                  <li>• Pay only for what you use</li>
                  <li>• No monthly commitments</li>
                  <li>• Volume-friendly as you scale</li>
                </ul>

                <div className="mt-5">
                  <span
                    className={[
                      "inline-flex items-center rounded-lg border px-3 py-1.5 text-xs",
                      isActive
                        ? "border-[var(--c-copper)] text-neutral-100"
                        : "border-neutral-800 text-neutral-300",
                    ].join(" ")}
                  >
                    {isActive ? "Selected" : "Select"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Estimator */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold">Monthly cost estimator</h2>
              <p className="mt-2 text-neutral-300">
                Get a quick sense of your spend without any jargon. Switch tiers anytime.
              </p>

              {/* Quick tier toggle inside estimator */}
              <div className="mt-4 flex gap-2">
                {(["Nano","Small","Large"] as TierKey[]).map((k) => {
                  const active = tier === k;
                  return (
                    <button
                      key={k}
                      onClick={() => setTier(k)}
                      className={[
                        "rounded-lg border px-3 py-1.5 text-xs",
                        active
                          ? "border-[var(--c-verdigris)] bg-neutral-900 text-neutral-100"
                          : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-900/70",
                      ].join(" ")}
                      aria-pressed={active}
                    >
                      {k}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 space-y-4">
                {/* Messages */}
                <label className="block text-sm text-neutral-300">
                  Messages per month
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={messages}
                    onChange={(e) => setMessages(Math.max(100, Number(e.target.value || 0)))}
                    className="mt-2 w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none placeholder:text-neutral-500 focus:border-neutral-700"
                    placeholder="1000"
                  />
                </label>

                {/* Length */}
                <div className="text-sm text-neutral-300">
                  Average reply length
                  <div className="mt-2 flex gap-2">
                    {LENGTHS.map((l) => {
                      const active = l.key === lengthKey;
                      return (
                        <button
                          key={l.key}
                          onClick={() => setLengthKey(l.key)}
                          className={[
                            "rounded-lg border px-3 py-1.5 text-xs",
                            active
                              ? "border-[var(--c-verdigris)] bg-neutral-900 text-neutral-100"
                              : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-900/70",
                          ].join(" ")}
                          aria-pressed={active}
                        >
                          {l.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <p className="mt-4 text-xs text-neutral-500">
                Estimates assume your prompt is shorter than the reply (we account for both automatically).
              </p>
            </div>

            {/* Result card */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="flex items-center justify-between">
                <div className="text-sm text-neutral-400">Your estimate</div>
                <a
                  href="/auth/login"
                  className="rounded-lg bg-[var(--c-copper)] px-3 py-1.5 text-xs font-medium text-neutral-900 hover:brightness-95"
                >
                  Get API Key
                </a>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="text-xs text-neutral-400">Tier</div>
                  <div className="mt-1 text-sm font-medium">{tier}</div>
                </div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="text-xs text-neutral-400">Messages</div>
                  <div className="mt-1 text-sm font-medium">{messages.toLocaleString()}</div>
                </div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-3">
                  <div className="text-xs text-neutral-400">Reply length</div>
                  <div className="mt-1 text-sm font-medium">
                    {LENGTHS.find((l) => l.key === lengthKey)?.label.split(" ")[0]}
                  </div>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-neutral-800 bg-neutral-900 p-4">
                <div className="text-neutral-300">Estimated monthly cost</div>
                <div className="mt-1 text-3xl font-semibold">
                  ${estimate.costUSD.toFixed(2)}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-neutral-400">
                  <div className="rounded border border-neutral-800 bg-neutral-950 p-2">
                    Prompt tokens (approx)
                    <div className="mt-1 font-mono text-neutral-300">
                      {estimate.inTokens.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded border border-neutral-800 bg-neutral-950 p-2">
                    Reply tokens (approx)
                    <div className="mt-1 font-mono text-neutral-300">
                      {estimate.outTokens.toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="mt-3 text-xs text-neutral-500">
                  That’s roughly {estimate.approxWords.toLocaleString()} words of AI-generated text this month.
                </div>
              </div>

              <div className="mt-4 text-xs text-neutral-500">
                Prices shown in USD. Taxes/VAT may apply. Actual usage varies by prompt and reply length.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Comparison (plain English) */}
      <section className="px-6 pb-20">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["No subscriptions", "Start and stop anytime. You’re billed only for what you use."],
            ["Friendly to budgets", "Many teams see meaningful savings compared to similar mini-model APIs."],
            ["Straightforward billing", "Clear usage records and exportable invoices."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
              <p className="mt-2 text-neutral-300">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <h3 className="text-2xl font-semibold">Ready to try {BRAND.short}?</h3>
          <p className="mt-3 text-neutral-300">
            Get an API key, open the Playground, and switch your base URL to{" "}
            <span className="font-mono text-neutral-200">{BRAND.apiBase}/v1</span>.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <a
              href="/auth/login"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Get API Key
            </a>
            <a
              href="/playground"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Try the Playground
            </a>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Need a custom quote? <a className="underline underline-offset-4" href="/contact">Talk to us</a>.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-6 pb-28">
        <div className="mx-auto max-w-4xl">
          <h3 className="text-xl font-semibold">Frequently asked</h3>
          <div className="mt-4 space-y-6 text-neutral-300">
            <div>
              <div className="font-medium">Do I need a subscription?</div>
              <p className="mt-1 text-neutral-400">No. It’s pure pay-as-you-go. You can top up or set a monthly cap for safety.</p>
            </div>
            <div>
              <div className="font-medium">How do you bill?</div>
              <p className="mt-1 text-neutral-400">
                Like a phone bill: every request shows how much text you sent and received. We total it up once a month.
              </p>
            </div>
            <div>
              <div className="font-medium">What if I don’t know my usage yet?</div>
              <p className="mt-1 text-neutral-400">
                Use the estimator above and start on Nano. You can switch tiers anytime without code changes.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
