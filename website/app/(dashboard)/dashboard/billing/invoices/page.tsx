"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Invoice = { id: string; date: string; amountUSD: number; status: "paid" | "open" | "void"; url?: string };

export default function InvoicesPage() {
  const [rows, setRows] = useState<Invoice[]>([]);

  useEffect(() => {
    // TODO: GET /api/billing/invoices
    setRows([
      { id: "inv_001", date: "2025-08-01", amountUSD: 29, status: "paid", url: "#" },
      { id: "inv_002", date: "2025-09-01", amountUSD: 29, status: "open", url: "#" },
    ]);
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", invoices: "Invoices" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Invoices</h1>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Invoice", "Date", "Amount", "Status", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.id}</td>
                    <td className="px-4 py-3">{new Date(r.date).toLocaleDateString()}</td>
                    <td className="px-4 py-3">${r.amountUSD.toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "paid" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        r.status === "open" ? "bg-amber-900/40 text-amber-300 border border-amber-900" :
                        "bg-neutral-800 text-neutral-300 border border-neutral-700"
                      ].join(" ")}>{r.status}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.url ? <a href={r.url} target="_blank" className="text-cyan-300 hover:text-cyan-200">View</a> : "—"}
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No invoices yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
