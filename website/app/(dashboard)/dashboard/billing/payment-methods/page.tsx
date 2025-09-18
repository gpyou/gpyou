"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Method = { id: string; brand?: string | null; last4?: string | null; exp_month?: number | null; exp_year?: number | null; default: boolean };

export default function PaymentMethodsPage() {
  const [methods, setMethods] = useState<Method[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/billing/payment-methods", { cache: "no-store" });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const rows: Method[] = (data.data || []).map((d: any) => ({
        id: d.id,
        brand: d.brand,
        last4: d.last4,
        exp_month: d.exp_month,
        exp_year: d.exp_year,
        default: Boolean(d.default),
      }));
      setMethods(rows);
    } catch (e: any) {
      setErr(e?.message || "failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  function setDefault(id: string) {
    fetch(`/api/billing/payment-methods/${encodeURIComponent(id)}/default`, { method: "POST" })
      .then((r) => { if (!r.ok) return r.text().then((t) => Promise.reject(new Error(t))); })
      .then(() => refresh())
      .catch((e) => setErr(e?.message || "failed"));
  }

  function remove(id: string) {
    fetch(`/api/billing/payment-methods/${encodeURIComponent(id)}`, { method: "DELETE" })
      .then((r) => { if (!r.ok) return r.text().then((t) => Promise.reject(new Error(t))); })
      .then(() => refresh())
      .catch((e) => setErr(e?.message || "failed"));
  }

  function add() {
    // For now, redirect to Customer Portal to add a card
    fetch("/api/billing/customer-portal", { method: "POST" })
      .then(async (r) => { if (!r.ok) throw new Error(await r.text()); return r.json(); })
      .then((data) => { if (data?.url) window.location.href = data.url; })
      .catch((e) => setErr(e?.message || "failed"));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", ["payment-methods"]: "Payment methods" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Payment methods</h1>

          <div className="mt-6 flex items-center gap-3">
            <button onClick={add} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
              Add payment method
            </button>
            <button onClick={() => add()} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
              Manage in Stripe
            </button>
            {err && <span className="text-sm text-red-400">{err}</span>}
          </div>

          <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Brand", "Card", "Exp", "Default", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {methods.map((m) => (
                  <tr key={m.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 uppercase">{m.brand || ''}</td>
                    <td className="px-4 py-3">•••• {m.last4 || ''}</td>
                    <td className="px-4 py-3">{m.exp_month && m.exp_year ? `${String(m.exp_month).padStart(2,'0')}/${String(m.exp_year).slice(-2)}` : ''}</td>
                    <td className="px-4 py-3">{m.default ? "Yes" : "No"}</td>
                    <td className="px-4 py-3 text-right">
                      {!m.default && <button onClick={() => setDefault(m.id)} className="mr-3 text-sm text-cyan-300 hover:text-cyan-200">Make default</button>}
                      <button onClick={() => remove(m.id)} className="text-sm text-red-300 hover:text-red-200">Remove</button>
                    </td>
                  </tr>
                ))}
                {!methods.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No payment methods.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
