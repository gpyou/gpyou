// app/(provider-dashboard)/provider/earnings/page.tsx
"use client";

import { useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type EpochRow = {
  epoch: string;       // e.g., "2025-W34"
  tokens: number;      // output tokens served
  usdEst: number;      // estimate prior to final claim
  uptimeMult: number;  // multiplier (0.8–1.2)
  p95Mult: number;     // multiplier (0.8–1.2)
  errorMult: number;   // multiplier (0.8–1.0+)
};

export default function ProviderEarningsPage() {
  const [rows] = useState<EpochRow[]>([
    { epoch: "2025-W35", tokens: 24_500_000, usdEst: 36.75, uptimeMult: 1.08, p95Mult: 1.02, errorMult: 0.99 },
    { epoch: "2025-W34", tokens: 19_900_000, usdEst: 30.10, uptimeMult: 1.05, p95Mult: 0.98, errorMult: 1.00 },
  ]);

  const totals = useMemo(() => {
    const tokens = rows.reduce((a, r) => a + r.tokens, 0);
    const usd = rows.reduce((a, r) => a + r.usdEst * r.uptimeMult * r.p95Mult * r.errorMult, 0);
    return { tokens, usd };
  }, [rows]);

  const currency = (n: number) =>
    n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });

  const pill = (txt: string) => <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", earnings: "Earnings" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Earnings</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Per-epoch totals with quality multipliers. Final payouts settle weekly when you submit claims.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="Lifetime tokens" value={rows.length ? rows.reduce((a, r) => a + r.tokens, 0).toLocaleString() : 0} />
            <Stat label="Lifetime USD (est.)" value={currency(totals.usd)} />
            <Stat label="Epochs" value={rows.length} />
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[820px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["Epoch", "Tokens", "USD (base est.)", "Uptime ×", "p95 ×", "Errors ×", "Adj. USD"].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const adj = r.usdEst * r.uptimeMult * r.p95Mult * r.errorMult;
                  return (
                    <tr key={r.epoch} className="border-t border-neutral-800">
                      <td className="px-4 py-3 font-medium text-neutral-100">{r.epoch}</td>
                      <td className="px-4 py-3">{r.tokens.toLocaleString()}</td>
                      <td className="px-4 py-3">{currency(r.usdEst)}</td>
                      <td className="px-4 py-3">{pill(r.uptimeMult.toFixed(2))}</td>
                      <td className="px-4 py-3">{pill(r.p95Mult.toFixed(2))}</td>
                      <td className="px-4 py-3">{pill(r.errorMult.toFixed(2))}</td>
                      <td className="px-4 py-3">{currency(adj)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 text-xs text-neutral-500">
            Multipliers are derived from uptime, latency, and correctness checks; see docs for the banding and S-curve logic.
          </div>

          {/* “How it’s calculated” explainer */}
          <div className="mt-8 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">How earnings are calculated</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">Base:</span> tokens_served × base_rate(model tier, region).</li>
              <li><span className="font-medium">Multipliers:</span> uptime (S-curve), error rate (inverse), p95 latency adherence (banded).</li>
              <li><span className="font-medium">Finalization:</span> weekly claim aggregates signed usage receipts into a Merkle proof.</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold text-neutral-100">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
    </div>
  );
}
