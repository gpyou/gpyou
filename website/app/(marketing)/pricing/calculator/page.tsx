// app/pricing/calculator/page.tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Tier = "Starter" | "Creator" | "Team";
type Region = "us-east" | "us-west" | "eu-west";
type Workload = "api-llm" | "studio-image" | "studio-video";
type ModelClass = "8B" | "14B" | "32B";

const PRICES = {
  // USD per 1M tokens (API), and rough credit costs for Studio workloads (mock)
  api: { "8B": 1.8, "14B": 2.4, "32B": 4.9 },
  studio: { image: 0.08, video: 0.35 }, // credits per run → pretend $1 = 1 credit
};

export default function PricingCalculatorPage() {
  const [tier, setTier] = useState<Tier>("Starter");
  const [region, setRegion] = useState<Region>("us-east");
  const [workload, setWorkload] = useState<Workload>("api-llm");
  const [model, setModel] = useState<ModelClass>("8B");
  const [promptTokens, setPromptTokens] = useState<number>(10_000);
  const [outputTokens, setOutputTokens] = useState<number>(30_000);
  const [studioJobs, setStudioJobs] = useState<number>(100);

  const monthlyUSD = useMemo(() => {
    if (workload === "api-llm") {
      const inM = promptTokens / 1_000_000;
      const outM = outputTokens / 1_000_000;
      const inRate = PRICES.api[model] * 0.25; // prompt discounted
      const outRate = PRICES.api[model];
      return inM * inRate + outM * outRate;
    } else if (workload === "studio-image") {
      return studioJobs * PRICES.studio.image;
    } else {
      return studioJobs * PRICES.studio.video;
    }
  }, [workload, model, promptTokens, outputTokens, studioJobs]);

  const currency = (n: number) =>
    n.toLocaleString(undefined, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    });

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ pricing: "Pricing", calculator: "Calculator" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">
            Cost Calculator
          </h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Model-aware, region-aware estimate using mocked rates. Swap inputs and see an instant monthly projection. Wire to live pricing later.
          </p>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-3">
          {/* Controls */}
          <div className="space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div>
              <label className="text-sm text-neutral-400">Tier</label>
              <select value={tier} onChange={(e) => setTier(e.target.value as Tier)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2">
                <option>Starter</option>
                <option>Creator</option>
                <option>Team</option>
              </select>
            </div>

            <div>
              <label className="text-sm text-neutral-400">Region</label>
              <select value={region} onChange={(e) => setRegion(e.target.value as Region)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2">
                <option value="us-east">US East</option>
                <option value="us-west">US West</option>
                <option value="eu-west">EU West</option>
              </select>
            </div>

            <div>
              <label className="text-sm text-neutral-400">Workload</label>
              <select value={workload} onChange={(e) => setWorkload(e.target.value as Workload)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2">
                <option value="api-llm">API — LLM</option>
                <option value="studio-image">Studio — Image</option>
                <option value="studio-video">Studio — Video</option>
              </select>
            </div>

            {workload === "api-llm" ? (
              <div className="space-y-3">
                <div>
                  <label className="text-sm text-neutral-400">Model</label>
                  <select value={model} onChange={(e) => setModel(e.target.value as ModelClass)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2">
                    <option>8B</option>
                    <option>14B</option>
                    <option>32B</option>
                  </select>
                </div>
                <div>
                  <label className="text-sm text-neutral-400">Prompt tokens / mo</label>
                  <input type="number" inputMode="numeric" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2" value={promptTokens} onChange={(e) => setPromptTokens(parseInt(e.target.value || "0", 10))} />
                </div>
                <div>
                  <label className="text-sm text-neutral-400">Output tokens / mo</label>
                  <input type="number" inputMode="numeric" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2" value={outputTokens} onChange={(e) => setOutputTokens(parseInt(e.target.value || "0", 10))} />
                </div>
              </div>
            ) : (
              <div>
                <label className="text-sm text-neutral-400">Jobs per month</label>
                <input type="number" inputMode="numeric" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2" value={studioJobs} onChange={(e) => setStudioJobs(parseInt(e.target.value || "0", 10))} />
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-lg font-semibold">Estimate</h2>
            <p className="mt-2 text-3xl font-medium">{currency(monthlyUSD)}</p>
            <p className="mt-2 text-sm text-neutral-400">Prices here are placeholders. Hook to live pricing and per-region SLOs later.</p>
            <div className="mt-4 flex gap-3">
              <Link href="/pricing" className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/15">Plans &amp; rates</Link>
              <Link href="/docs/quickstart" className="rounded-xl border border-neutral-700 px-4 py-2 text-sm hover:border-neutral-600">API Quickstart</Link>
            </div>
          </div>

          {/* Explainer */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-lg font-semibold">How we bill</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>API: per token (prompt cheaper than output).</li>
              <li>Studio: credit per job (image / video presets).</li>
              <li>Volume discounts and reserved capacity at GA.</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
