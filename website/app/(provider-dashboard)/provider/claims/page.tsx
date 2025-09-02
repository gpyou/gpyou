// app/(provider-dashboard)/provider/claims/page.tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type ClaimRow = {
  weekEnding: string; // ISO date
  gpy: number;
  usdEst: number;
  status: "unclaimed" | "pending" | "claimed";
  txHash?: string;
};

export default function ProviderClaimsPage() {
  const [rows] = useState<ClaimRow[]>([
    { weekEnding: "2025-08-24", gpy: 1200.4, usdEst: 41.22, status: "claimed", txHash: "0xabc…123" },
    { weekEnding: "2025-08-31", gpy: 1480.9, usdEst: 50.77, status: "unclaimed" },
  ]);

  const totalUnclaimed = useMemo(() => rows.filter(r => r.status === "unclaimed").reduce((a, r) => a + r.gpy, 0), [rows]);

  const pill = (txt: string) => <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", claims: "Claims" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Weekly Claims</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Submit a claim to receive GPY for your verified work. Each claim bundles receipts into a Merkle proof.
          </p>

          <div className="mt-6 flex items-center gap-3">
            <button disabled={!totalUnclaimed} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm text-neutral-100 hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60">
              Claim all ({totalUnclaimed.toFixed(2)} GPY)
            </button>
            <Link href="/docs/onchain/merkle-payouts" className="text-sm text-cyan-300 hover:text-cyan-200">How payouts work</Link>
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["Week ending", "GPY", "USD est.", "Status", "Transaction"].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.weekEnding} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium text-neutral-100">{new Date(r.weekEnding).toDateString()}</td>
                    <td className="px-4 py-3">{r.gpy.toLocaleString()}</td>
                    <td className="px-4 py-3">${r.usdEst.toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "claimed" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        r.status === "pending" ? "bg-amber-900/40 text-amber-300 border border-amber-900" :
                        "bg-neutral-800 text-neutral-300 border border-neutral-700"
                      ].join(" ")}>{r.status}</span>
                    </td>
                    <td className="px-4 py-3">
                      {r.txHash ? <a className="text-cyan-300 hover:text-cyan-200" href={`https://arbiscan.io/tx/${r.txHash}`} target="_blank">View on Arbiscan</a> : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            After a claim is submitted, settlement occurs on-chain; use the explorer link to verify inclusion.
          </p>
        </div>
      </section>
    </main>
  );
}
