"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type InvoiceVM = { id: string; created: number; amountUSD: number; status: string; url?: string };

export default function InvoicesPage() {
  const [rows, setRows] = useState<InvoiceVM[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [startingAfter, setStartingAfter] = useState<string | null>(null);

  async function load(next?: boolean) {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({ limit: "20" });
      if (next && startingAfter) qs.set("starting_after", startingAfter);
      const res = await fetch(`/api/billing/invoices?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const items: InvoiceVM[] = (data.data || []).map((d: any) => ({
        id: d.id,
        created: Number(d.created || 0),
        amountUSD: Number(d.amount_paid ?? d.amount_due ?? 0) / 100.0,
        status: String(d.status || ""),
        url: d.hosted_invoice_url || d.invoice_pdf || undefined,
      }));
      setHasMore(Boolean(data.has_more));
      setStartingAfter(items.length ? items[items.length - 1].id : null);
      setRows((prev) => next ? [...prev, ...items] : items);
    } catch (e: any) {
      setErr(e?.message || "failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(false); }, []);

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
                    <td className="px-4 py-3">{r.created ? new Date(r.created * 1000).toLocaleDateString() : ""}</td>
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

          {err && <div className="mt-3 text-sm text-red-400">{err}</div>}
          <div className="mt-4">
            <button disabled={loading || !hasMore} onClick={() => load(true)} className={`rounded-lg border border-neutral-700 px-3 py-2 text-sm ${hasMore ? 'hover:border-neutral-500 hover:bg-neutral-100/10' : 'opacity-50'}`}>
              {loading ? 'Loading…' : hasMore ? 'Load more' : 'No more invoices'}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
