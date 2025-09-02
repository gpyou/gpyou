"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Epoch = { epoch: string; start: string; end: string; totalSponsoredGPUmin: number; decayFactor: number; notes?: string };

export default function EmissionsPage() {
  const [rows, setRows] = useState<Epoch[]>([]);

  useEffect(() => {
    // TODO: GET /api/onchain/emissions (read-only schedule of sponsored compute & decay)
    setRows([
      { epoch: "2025-W34", start: "2025-08-18", end: "2025-08-24", totalSponsoredGPUmin: 250_000, decayFactor: 0.98, notes: "Bootstrap" },
      { epoch: "2025-W35", start: "2025-08-25", end: "2025-08-31", totalSponsoredGPUmin: 240_000, decayFactor: 0.98 },
    ]);
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", onchain: "On-chain", emissions: "Emissions" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Sponsored compute emissions</h1>
          <p className="mt-2 text-sm text-neutral-400">Read-only schedule of sponsored GPU minutes and decay parameters.</p>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[860px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Epoch", "Start", "End", "Sponsored GPU-min", "Decay", "Notes"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.epoch} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.epoch}</td>
                    <td className="px-4 py-3">{new Date(r.start).toLocaleDateString()}</td>
                    <td className="px-4 py-3">{new Date(r.end).toLocaleDateString()}</td>
                    <td className="px-4 py-3">{r.totalSponsoredGPUmin.toLocaleString()}</td>
                    <td className="px-4 py-3">{r.decayFactor.toFixed(2)}</td>
                    <td className="px-4 py-3">{r.notes ?? "—"}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-neutral-400">No emissions posted.</td></tr>}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">This schedule is determined by governance and published for transparency.</p>
        </div>
      </section>
    </main>
  );
}
