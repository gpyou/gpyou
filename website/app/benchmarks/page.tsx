// ===== File: app/benchmarks/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

const UPDATED_BENCH = "August 26, 2025";

type Row = {
  model: string;
  ctx: string;
  testset: string;
  costPerM: number; // USD per 1,000,000 output tokens
  p95_us_east: number; // ms
  p95_eu_west: number; // ms
  hitRateHot: number; // % cache hit with warm start
};

const SUMMARY: Row[] = [
  {
    model: "meta-llama/Llama-3.1-8B-Instruct",
    ctx: "8k",
    testset: "GPYou synthetic chat (long) v1",
    costPerM: 1.50,
    p95_us_east: 480,
    p95_eu_west: 610,
    hitRateHot: 82,
  },
  {
    model: "mistralai/Mixtral-8x7B-Instruct-v0.1",
    ctx: "32k",
    testset: "GPYou synthetic chat (tools) v1",
    costPerM: 1.80,
    p95_us_east: 520,
    p95_eu_west: 640,
    hitRateHot: 76,
  },
  {
    model: "Qwen/Qwen2.5-Coder-7B-Instruct",
    ctx: "16k",
    testset: "GPYou code chat v1",
    costPerM: 1.40,
    p95_us_east: 490,
    p95_eu_west: 620,
    hitRateHot: 70,
  },
];

export default function BenchmarksPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        items={[
          { href: "/", label: "Home" },
          { href: "/benchmarks", label: "Benchmarks" },
        ]}
      />

      {/* Hero */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Benchmarks</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Comparative results for popular instruction‑tuned models running on the GPYou Network. This page will link
            receipts and run manifests once the public artifacts service is live.
          </p>
          <p className="mt-2 text-xs text-neutral-500">Updated {UPDATED_BENCH}</p>
        </div>
      </section>

      {/* Summary table */}
      <section className="px-6 py-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Summary</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Model</th>
                  <th className="px-4 py-3 text-left font-medium">Context</th>
                  <th className="px-4 py-3 text-left font-medium">Test set</th>
                  <th className="px-4 py-3 text-left font-medium">Cost / 1M tokens</th>
                  <th className="px-4 py-3 text-left font-medium">p95 us‑east</th>
                  <th className="px-4 py-3 text-left font-medium">p95 eu‑west</th>
                  <th className="px-4 py-3 text-left font-medium">Cache hit (hot)</th>
                </tr>
              </thead>
              <tbody>
                {SUMMARY.map((r) => (
                  <tr key={r.model} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 font-mono text-neutral-200">{r.model}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.ctx}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.testset}</td>
                    <td className="px-4 py-3 text-neutral-300">${r.costPerM.toFixed(2)}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.p95_us_east} ms</td>
                    <td className="px-4 py-3 text-neutral-300">{r.p95_eu_west} ms</td>
                    <td className="px-4 py-3 text-neutral-300">{r.hitRateHot}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Costs are illustrative &mdash; final public pricing may vary. Latencies measured server‑side, excluding client
            network jitter.
          </p>
        </div>
      </section>

      {/* Methodology */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Methodology</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">Harness:</span> deterministic runners with fixed temperature and seed.</li>
              <li><span className="font-medium">Sampling:</span> 200 requests/model/region, 95% confidence for latency stats.</li>
              <li><span className="font-medium">Warm vs cold:</span> hot runs use pre‑warmed caches; cold runs start empty.</li>
              <li><span className="font-medium">Receipts:</span> each request produces a signed usage receipt (metadata only).</li>
              <li><span className="font-medium">Artifacts:</span> per‑run manifest includes model digest, container tag, and commit hash.</li>
            </ul>

            <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`// Example benchmark manifest (abbreviated)
{
  "run_id": "bm-2025-08-24-us-east-llama31-8b",
  "model": "meta-llama/Llama-3.1-8B-Instruct",
  "region": "us-east",
  "container": "gpynet/infer:v0.3.1",
  "tokenizer": "tiktoken:gpyou-r1",
  "params": { "temperature": 0.2, "top_p": 0.9, "max_tokens": 256 },
  "samples": 200,
  "metrics": { "p50": 210, "p95": 480, "hit_rate_hot": 0.82 }
}`}</pre>
            </div>

            <div className="mt-4 text-sm text-neutral-400">
              See <Link href="/network" className="underline underline-offset-4">Network</Link> for regional capacity and <Link href="/status" className="underline underline-offset-4">Status</Link> for live signals.
            </div>
          </div>
        </div>
      </section>

      {/* Recent runs (static examples) */}
      <section className="px-6 pb-16 pt-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Recent runs</h2>
          <ul className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <li className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
              <div className="flex items-baseline justify-between">
                <div className="font-medium text-neutral-200">bm-2025-08-24-us-east-llama31-8b</div>
                <span className="rounded-md bg-emerald-600/20 px-2 py-0.5 text-xs text-emerald-300">Completed</span>
              </div>
              <div className="mt-1 text-neutral-400">Llama‑3.1‑8B‑Instruct • us‑east • 200 samples</div>
            </li>
            <li className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
              <div className="flex items-baseline justify-between">
                <div className="font-medium text-neutral-200">bm-2025-08-23-eu-west-mixtral-8x7b</div>
                <span className="rounded-md bg-emerald-600/20 px-2 py-0.5 text-xs text-emerald-300">Completed</span>
              </div>
              <div className="mt-1 text-neutral-400">Mixtral‑8x7B‑Instruct • eu‑west • 200 samples</div>
            </li>
          </ul>
        </div>
      </section>
    </main>
  );
}