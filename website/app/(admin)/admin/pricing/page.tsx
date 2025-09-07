"use client";

import { useEffect, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import { usePricingClient } from "@/lib/pricing.client";

export default function AdminPricingPage() {
  const { spec, minUsdPer1M } = usePricingClient();
  const [floor, setFloor] = useState(0);
  const [cap, setCap] = useState(0);

  useEffect(() => {
    async function fetchCaps() {
      try {
        const res = await fetch(`${GATEWAY_BASE}/v1/provider/pricing/caps`);
        if (res.ok) {
          const data = await res.json();
          setFloor(data.floor ?? 0);
          setCap(data.cap ?? 0);
        }
      } catch {
        /* ignore */
      }
    }
    fetchCaps();
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Pricing</h1>
          <p className="mt-2 text-sm text-neutral-400">Live provider asks and global caps.</p>

          <div className="mt-4 grid gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Global floor multiplier</div>
              <input
                value={floor}
                onChange={(e) => setFloor(Number(e.target.value))}
                type="number"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Global cap multiplier</div>
              <input
                value={cap}
                onChange={(e) => setCap(Number(e.target.value))}
                type="number"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="mb-2 text-xl font-semibold">Per-region asks (min per 1M tokens)</h2>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">Region</th>
                    <th className="px-3 py-2 font-medium">Min $/1M</th>
                    <th className="px-3 py-2 font-medium">Median</th>
                    <th className="px-3 py-2 font-medium">P90</th>
                  </tr>
                </thead>
                <tbody>
                  {spec &&
                    Object.entries(spec.regions).map(([r, v]) => (
                      <tr key={r} className="border-t border-neutral-800">
                        <td className="px-3 py-2">{r}</td>
                        <td className="px-3 py-2">{(v.min * 1000).toFixed(2)}</td>
                        <td className="px-3 py-2">{(v.median * 1000).toFixed(2)}</td>
                        <td className="px-3 py-2">{(v.p90 * 1000).toFixed(2)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
