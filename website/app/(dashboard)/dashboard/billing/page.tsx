"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Plan = "Free" | "Starter" | "Creator" | "Team";
type PaymentMethod = { id: string; brand: string; last4: string; exp: string; default: boolean };

export default function BillingPage() {
  const [plan, setPlan] = useState<Plan>("Starter");
  const [creditsUSD, setCreditsUSD] = useState<number | null>(null);
  const [tx, setTx] = useState<{ id: string; type: string; amount_usd: number; balance_after: number; reference?: string; created: number }[]>([]);
  const [loadingBal, setLoadingBal] = useState(true);
  const [balErr, setBalErr] = useState<string | null>(null);
  const [txCursor, setTxCursor] = useState<string | null>(null);
  const [txHasMore, setTxHasMore] = useState(false);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);

  useEffect(() => {
    async function loadBalance() {
      try {
        const res = await fetch("/api/billing/credits/summary", { cache: "no-store" });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        setCreditsUSD(data.balance_usd);
      } catch (e: any) {
        setBalErr(e?.message || "failed to load");
      } finally {
        setLoadingBal(false);
      }
    }
    async function loadTx(next?: boolean) {
      try {
        const qs = new URLSearchParams({ limit: "25" });
        if (next && txCursor) qs.set("cursor", txCursor);
        const res = await fetch(`/api/billing/credits/transactions?${qs.toString()}`, { cache: "no-store" });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        const rows = (data.data || []).map((t: any) => ({
          id: t.id,
          type: t.type,
          amount_usd: Number(t.amount_usd || 0),
          balance_after: Number(t.balance_after || 0),
          reference: t.reference || undefined,
          created: Number(t.created || 0),
        }));
        setTxHasMore(Boolean(data.has_more));
        setTxCursor(data.next_cursor || null);
        setTx((prev) => next ? [...prev, ...rows] : rows);
      } catch (e) {
        // ignore
      }
    }
    loadBalance();
    loadTx();

    // TODO: replace with real payment methods
    setMethods([
      { id: "pm_1", brand: "visa", last4: "4242", exp: "04/27", default: true },
      { id: "pm_2", brand: "mastercard", last4: "4444", exp: "08/28", default: false },
    ]);
  }, []);

  const defaultMethod = useMemo(() => methods.find((m) => m.default), [methods]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Billing</h1>
          <p className="mt-2 text-sm text-neutral-400">Plan, credits balance, and payment methods.</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Card title="Current plan" body={
              <>
                <div className="text-xl font-semibold">{plan}</div>
                <Link href="/dashboard/billing/credits" className="mt-2 inline-block text-sm text-cyan-300 hover:text-cyan-200">View plans & add credits</Link>
              </>
            } />
            <Card
              title="Credits balance (Studio)"
              body={
                loadingBal ? (
                  <div className="text-sm text-neutral-400">Loading...</div>
                ) : balErr ? (
                  <div className="text-sm text-red-500">{balErr}</div>
                ) : (
                  <div className="text-xl font-semibold">${(creditsUSD ?? 0).toFixed(2)}</div>
                )
              }
            />
            <Card title="Default payment method" body={
              defaultMethod ? (
                <div className="text-sm">
                  <div className="font-medium uppercase">{defaultMethod.brand}</div>
                  <div>•••• {defaultMethod.last4} · {defaultMethod.exp}</div>
                  <Link href="/dashboard/billing/payment-methods" className="mt-2 inline-block text-sm text-cyan-300 hover:text-cyan-200">Manage methods</Link>
                </div>
              ) : (
                <div className="text-sm">No payment method. <Link href="/dashboard/billing/payment-methods" className="text-cyan-300 hover:text-cyan-200">Add one</Link>.</div>
              )
            } />
          </div>

          <div className="mt-8 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Invoices</h2>
            <p className="mt-1 text-sm text-neutral-400">Download receipts and view details.</p>
            <Link href="/dashboard/billing/invoices" className="mt-3 inline-block rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Open invoices</Link>
          </div>

          <div className="mt-8 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Recent credits activity</h2>
            <p className="mt-1 text-sm text-neutral-400">Purchases and debits (latest 25).</p>
            {loadingBal ? (
              <div className="mt-3 text-sm text-neutral-400">Loading...</div>
            ) : tx.length === 0 ? (
              <div className="mt-3 text-sm text-neutral-400">No recent activity.</div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-neutral-400">
                    <tr>
                      <th className="py-2 pr-4 text-left font-normal">When</th>
                      <th className="py-2 pr-4 text-left font-normal">Type</th>
                      <th className="py-2 pr-4 text-right font-normal">Amount (USD)</th>
                      <th className="py-2 pr-4 text-right font-normal">Balance</th>
                      <th className="py-2 pr-4 text-left font-normal">Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tx.map((t) => (
                      <tr key={t.id} className="border-t border-neutral-800">
                        <td className="py-2 pr-4 text-neutral-300">{t.created ? new Date(t.created).toLocaleString() : ''}</td>
                        <td className="py-2 pr-4 text-neutral-300">{t.type}</td>
                        <td className={`py-2 pr-4 text-right font-medium ${t.amount_usd >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                          {t.amount_usd >= 0 ? '+' : ''}${Math.abs(t.amount_usd).toFixed(2)}
                        </td>
                        <td className="py-2 pr-4 text-right text-neutral-300">{t.balance_after}</td>
                        <td className="py-2 pr-4 text-neutral-400 truncate max-w-[240px]">{t.reference || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4">
              <button disabled={!txHasMore} onClick={() => {
                if (txHasMore) {
                  (async () => {
                    try {
                      const qs = new URLSearchParams({ limit: '25' });
                      if (txCursor) qs.set('cursor', txCursor);
                      const res = await fetch(`/api/billing/credits/transactions?${qs.toString()}`, { cache: 'no-store' });
                      if (!res.ok) throw new Error(await res.text());
                      const data = await res.json();
                      const rows = (data.data || []).map((t: any) => ({
                        id: t.id,
                        type: t.type,
                        amount_usd: Number(t.amount_usd || 0),
                        balance_after: Number(t.balance_after || 0),
                        reference: t.reference || undefined,
                        created: Number(t.created || 0),
                      }));
                      setTx(prev => [...prev, ...rows]);
                      setTxHasMore(Boolean(data.has_more));
                      setTxCursor(data.next_cursor || null);
                    } catch { /* ignore */ }
                  })();
                }
              }} className={`rounded-lg border border-neutral-700 px-3 py-2 text-sm ${txHasMore ? 'hover:border-neutral-500 hover:bg-neutral-100/10' : 'opacity-50'}`}>Load more</button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Card({ title, body }: { title: string; body: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-sm text-neutral-400">{title}</div>
      <div className="mt-1">{body}</div>
    </div>
  );
}
