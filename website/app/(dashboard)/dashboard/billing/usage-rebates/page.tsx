"use client";

import { useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Rebate = { weekEnding: string; tokens: number; gpyRebate: number; status: "pending" | "credited" };

export default function UsageRebatesPage() {
  const [rows] = useState<Rebate[]>([
    { weekEnding: "2025-08-24", tokens: 1_250_000, gpyRebate: 50, status: "credited" },
    { weekEnding: "2025-08-31", tokens: 1_800_000, gpyRebate: 72, status: "pending" },
  ]);

  const totals = useMemo(() => ({
    tokens: rows.reduce((a, r) => a + r.tokens, 0),
    gpy: rows.reduce((a, r) => a + r.gpyRebate, 0),
  }), [rows]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", ["usage-rebates"]: "Usage rebates" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">GPY usage rebates</h1>
          <p className="mt-2 text-sm text-neutral-400">When enabled, a portion of your spend is rebated in GPY each week.</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Stat label="Lifetime tokens" value={totals.tokens.toLocaleString()} />
            <Stat label="Lifetime rebates (GPY)" value={totals.gpy.toLocaleString()} />
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Week ending", "Tokens", "Rebate (GPY)", "Status"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.weekEnding} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{new Date(r.weekEnding).toDateString()}</td>
                    <td className="px-4 py-3">{r.tokens.toLocaleString()}</td>
                    <td className="px-4 py-3">{r.gpyRebate.toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "credited" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        "bg-amber-900/40 text-amber-300 border border-amber-900"
                      ].join(" ")}>{r.status}</span>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-neutral-400">No rebates yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">Rebates post after weekly reconciliation. Exchange rate is captured at posting time.</p>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
    </div>
  );
}
