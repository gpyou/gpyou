// ===== File: app/network/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { REGIONS, type RegionCode } from "../models/_data";

// Static placeholder data (replace with live API fetches later)
type RegionRow = {
  code: RegionCode;
  providersOnline: number;
  gpusOnline: number;
  vramTb: number; // total advertised VRAM in terabytes
  p50ms: number;
  p95ms: number;
};

const UPDATED = "August 26, 2025";

const REGIONAL_CAPACITY: RegionRow[] = [
  { code: "us-east", providersOnline: 142, gpusOnline: 311, vramTb: 88.6, p50ms: 230, p95ms: 480 },
  { code: "us-west", providersOnline: 97, gpusOnline: 201, vramTb: 57.2, p50ms: 260, p95ms: 520 },
  { code: "eu-west", providersOnline: 81, gpusOnline: 175, vramTb: 49.4, p50ms: 320, p95ms: 600 },
];

type WarmMap = Partial<Record<RegionCode, number>>;
const TOP_MODELS: { id: string; warm: WarmMap }[] = [
  {
    id: "meta-llama/Llama-3.1-8B-Instruct",
    warm: { "us-east": 86, "us-west": 79, "eu-west": 74 },
  },
  {
    id: "mistralai/Mixtral-8x7B-Instruct-v0.1",
    warm: { "us-east": 71, "us-west": 64, "eu-west": 60 },
  },
  {
    id: "Qwen/Qwen2.5-Coder-7B-Instruct",
    warm: { "us-east": 62, "us-west": 58, "eu-west": 55 },
  },
];

function pillPct(p: number) {
  const sev = p >= 85 ? "emerald" : p >= 65 ? "amber" : "red";
  const cls =
    sev === "emerald"
      ? "bg-emerald-600/20 text-emerald-300"
      : sev === "amber"
      ? "bg-amber-600/20 text-amber-300"
      : "bg-red-600/20 text-red-300";
  return <span className={`rounded-md px-2 py-0.5 text-xs ${cls}`}>{p}%</span>;
}

function pillMs(ms: number) {
  const sev = ms <= 300 ? "emerald" : ms <= 500 ? "amber" : "red";
  const cls =
    sev === "emerald"
      ? "bg-emerald-600/20 text-emerald-300"
      : sev === "amber"
      ? "bg-amber-600/20 text-amber-300"
      : "bg-red-600/20 text-red-300";
  return <span className={`rounded-md px-2 py-0.5 text-xs ${cls}`}>{ms} ms</span>;
}

export default function NetworkPage() {
  const regionCodes = Object.keys(REGIONS) as RegionCode[];

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        items={[
          { href: "/", label: "Home" },
          { href: "/network", label: "Network" },
        ]}
      />

      {/* Hero */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">The GPYou Network</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Live view of provider capacity, regional latency, and cache warmness. Numbers below are illustrative
            until the telemetry backend is connected.
          </p>
          <p className="mt-2 text-xs text-neutral-500">Updated {UPDATED}</p>
        </div>
      </section>

      {/* Capacity by region */}
      <section className="px-6 py-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Capacity by region</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Region</th>
                  <th className="px-4 py-3 text-left font-medium">Providers online</th>
                  <th className="px-4 py-3 text-left font-medium">GPUs online</th>
                  <th className="px-4 py-3 text-left font-medium">Advertised VRAM</th>
                  <th className="px-4 py-3 text-left font-medium">p50</th>
                  <th className="px-4 py-3 text-left font-medium">p95</th>
                </tr>
              </thead>
              <tbody>
                {REGIONAL_CAPACITY.map((r) => (
                  <tr key={r.code} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 text-neutral-200">{REGIONS[r.code]}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.providersOnline.toLocaleString()}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.gpusOnline.toLocaleString()}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.vramTb.toFixed(1)} TB</td>
                    <td className="px-4 py-3">{pillMs(r.p50ms)}</td>
                    <td className="px-4 py-3">{pillMs(r.p95ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            p50/p95 reflect successful request latencies measured at the gateway; client network jitter excluded.
          </p>
        </div>
      </section>

      {/* Cache warmness */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Cache warmness (top models)</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Model</th>
                  {regionCodes.map((k) => (
                    <th key={k} className="px-4 py-3 text-left font-medium">{REGIONS[k]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TOP_MODELS.map((m) => (
                  <tr key={m.id} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 font-mono text-neutral-200">{m.id}</td>
                    {regionCodes.map((k) => {
                      const pct = m.warm[k] ?? 0;
                      return (
                        <td key={`${m.id}-${k}`} className="px-4 py-3">{pillPct(pct)}</td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Warmness indicates the share of providers in a region that have the model cached and ready to serve.
          </p>
        </div>
      </section>

      {/* Routing policy */}
      <section className="px-6 pb-16 pt-6">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Routing policy (at a glance)</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">Region affinity:</span> prefer same‑region or nearest low‑latency region.</li>
              <li><span className="font-medium">Cache hit potential:</span> prioritize nodes with the requested model warm.</li>
              <li><span className="font-medium">Quality &amp; reputation:</span> factor error rates, PoI checks, and recent p95.</li>
              <li><span className="font-medium">Fairness:</span> smooth load to avoid single‑provider hotspots.</li>
            </ul>
            <div className="mt-4 text-sm text-neutral-400">
              See <Link href="/status" className="underline underline-offset-4">Status</Link> for live signals and <Link href="/benchmarks" className="underline underline-offset-4">Benchmarks</Link> for methodology.
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}