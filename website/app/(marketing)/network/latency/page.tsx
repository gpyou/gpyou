// app/network/latency/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { REGIONS, type RegionCode } from "../../models/_data";

type Row = { code: RegionCode; p50ms: number; p95ms: number; uptime24h: number; uptime7d: number };

const ROWS: Row[] = [
  { code: "us-east", p50ms: 230, p95ms: 480, uptime24h: 99.99, uptime7d: 99.98 },
  { code: "us-west", p50ms: 260, p95ms: 520, uptime24h: 99.95, uptime7d: 99.96 },
  { code: "eu-west", p50ms: 320, p95ms: 600, uptime24h: 99.98, uptime7d: 99.97 },
];

const pill = (txt: string) => (
  <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>
);

export default function NetworkLatencyPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ network: "Network", latency: "Latency" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Latency</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Region p50/p95 (demo data). When live, this table will stream from the status API.
          </p>

          <div className="mt-6 overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Region</th>
                  <th className="px-4 py-3 text-left font-medium">24h Uptime</th>
                  <th className="px-4 py-3 text-left font-medium">7d Uptime</th>
                  <th className="px-4 py-3 text-left font-medium">p50</th>
                  <th className="px-4 py-3 text-left font-medium">p95</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.code} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 text-neutral-200">{REGIONS[r.code]}</td>
                    <td className="px-4 py-3">{pill(`${r.uptime24h.toFixed(2)}%`)}</td>
                    <td className="px-4 py-3">{pill(`${r.uptime7d.toFixed(2)}%`)}</td>
                    <td className="px-4 py-3">{pill(`${r.p50ms} ms`)}</td>
                    <td className="px-4 py-3">{pill(`${r.p95ms} ms`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-2 text-xs text-neutral-500">
            Measured at the gateway; excludes client network jitter.
          </p>
        </div>
      </section>
    </main>
  );
}
