"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import { usePricingClient } from "@/lib/pricing.client";

type Override = {
  id: string;
  provider_id?: string | null;
  model_id?: string | null;
  region?: string | null;
  delta_pct?: number | null;
  floor?: number | null;
  ceiling?: number | null;
  reason?: string | null;
  created_at: string;
};

export default function AdminPricingPage() {
  const { spec } = usePricingClient();
  const [overrides, setOverrides] = useState<Override[]>([]);

  useEffect(() => {
    async function fetchOverrides() {
      try {
        const res = await fetch(`${GATEWAY_BASE}/admin/pricing/overrides`, { credentials: "include" });
        if (res.ok) setOverrides(await res.json());
      } catch {
        /* ignore */
      }
    }
    fetchOverrides();
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<string, { region: string; per1k: number; notes?: string }[]>();
    for (const row of spec?.models ?? []) {
      const arr = m.get(row.modelId) ?? [];
      arr.push({ region: row.region, per1k: row.per1kTokensCredits, notes: row.notes });
      m.set(row.modelId, arr);
    }
    return m;
  }, [spec]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Pricing</h1>
          <p className="mt-2 text-sm text-neutral-400">Current effective credits by model & region; overrides are read-only.</p>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="mb-2 text-xl font-semibold">Effective rates (credits per 1k tokens)</h2>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Region</th>
                    <th className="px-3 py-2 font-medium">Cr/1k</th>
                    <th className="px-3 py-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {[...grouped.entries()].flatMap(([model, rows]) =>
                    rows.map((r, i) => (
                      <tr key={`${model}:${r.region}:${i}`} className="border-t border-neutral-800">
                        <td className="px-3 py-2 font-mono">{model}</td>
                        <td className="px-3 py-2">{r.region}</td>
                        <td className="px-3 py-2">{r.per1k.toFixed(3)}</td>
                        <td className="px-3 py-2 text-neutral-400">{r.notes ?? ""}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="mb-2 text-xl font-semibold">Overrides (latest first)</h2>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">When</th>
                    <th className="px-3 py-2 font-medium">Provider</th>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Region</th>
                    <th className="px-3 py-2 font-medium">Δ%</th>
                    <th className="px-3 py-2 font-medium">Floor</th>
                    <th className="px-3 py-2 font-medium">Ceiling</th>
                    <th className="px-3 py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {overrides.map((o) => (
                    <tr key={o.id} className="border-t border-neutral-800">
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(o.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2 font-mono text-xs">{o.provider_id ?? "*"}</td>
                      <td className="px-3 py-2 font-mono text-xs">{o.model_id ?? "*"}</td>
                      <td className="px-3 py-2">{o.region ?? "*"}</td>
                      <td className="px-3 py-2">{o.delta_pct ?? 0}</td>
                      <td className="px-3 py-2">{o.floor ?? ""}</td>
                      <td className="px-3 py-2">{o.ceiling ?? ""}</td>
                      <td className="px-3 py-2 text-neutral-400">{o.reason ?? ""}</td>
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
