"use client";

import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Claim = { epoch: number; amountWei: string; gpy: number; status: "unclaimed" | "pending" | "claimed"; tx?: string; proofUrl?: string };

export default function PayoutsPage() {
  const [rows, setRows] = useState<Claim[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/providers/payouts/summary?limit=12", { cache: "no-store" });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        const items: Claim[] = (data.data || []).map((d: any) => ({ epoch: Number(d.epoch), amountWei: String(d.amount_wei), gpy: Number(d.amount_wei) / 1e18, status: "unclaimed" }));
        setRows(items);
      } catch {
        setRows([]);
      }
    })();
  }, []);

  const totals = useMemo(() => ({
    gpy: rows.reduce((a, r) => a + r.gpy, 0),
    unclaimed: rows.filter((r) => r.status === "unclaimed").reduce((a, r) => a + r.gpy, 0),
  }), [rows]);

  function claimAll() {
    // TODO: POST /api/onchain/payouts/claim-all
    alert(`Claiming ~${totals.unclaimed.toFixed(2)} GPY (mock)`);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", onchain: "On-chain", payouts: "Payouts" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Merkle payouts</h1>
          <p className="mt-2 text-sm text-neutral-400">Weekly claims with proofs and transaction history.</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr,220px,220px]">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm text-neutral-400">Total GPY</div>
              <div className="text-2xl font-semibold">{totals.gpy.toFixed(2)} GPY</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm text-neutral-400">Unclaimed</div>
              <div className="text-2xl font-semibold">{totals.unclaimed.toFixed(2)} GPY</div>
            </div>
            <div className="flex items-end">
              <button onClick={claimAll} disabled={!totals.unclaimed} className="h-[46px] w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">Claim all</button>
            </div>
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[820px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Epoch", "Amount (GPY)", "Status", "Proof", "Transaction"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.epoch} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{r.epoch}</td>
                    <td className="px-4 py-3">{r.gpy.toFixed(4)}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "claimed" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        r.status === "pending" ? "bg-amber-900/40 text-amber-300 border border-amber-900" :
                        "bg-neutral-800 text-neutral-300 border border-neutral-700"
                      ].join(" ")}>{r.status}</span>
                    </td>
                    <td className="px-4 py-3">
                      <a href={`/api/providers/payouts/proof?epoch=${r.epoch}`} target="_blank" className="text-cyan-300 hover:text-cyan-200">View proof</a>
                    </td>
                    <td className="px-4 py-3">{r.tx ? <a href={`https://arbiscan.io/tx/${r.tx}`} target="_blank" className="text-cyan-300 hover:text-cyan-200">Arbiscan</a> : "—"}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No payouts found.</td></tr>}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">Claims settle to your configured wallet. Proofs are generated from weekly Merkle roots.</p>
        </div>
      </section>
    </main>
  );
}
