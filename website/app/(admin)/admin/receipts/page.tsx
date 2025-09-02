// app/(admin)/admin/receipts/page.tsx
"use client";

import { useEffect, useState } from "react";

type DailyRow = { day: string; requests: number; prompt_tokens: number; output_tokens: number; total_tokens: number; price_usd: number };

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function AdminReceiptsPage() {
  const [gateway, setGateway] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [rows, setRows] = useState<DailyRow[] | null>(null);

  useEffect(() => {
    setGateway(getLS("admin.gateway", "http://127.0.0.1:8787"));
    setApiKey(getLS("admin.apiKey", ""));
  }, []);

  async function refresh() {
    const r = await fetch(`${gateway}/v1/usage/daily?days=90`, {
      headers: { "content-type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    });
    setRows(await r.json());
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Receipts</h1>
          <p className="mt-2 text-sm text-neutral-400">Daily usage aggregates. TODO: add per-receipt list + verify UI when Gateway exposes it.</p>

          <div className="mt-6">
            <button onClick={refresh} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh</button>
          </div>

          {!!rows && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-800">
              <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>{["Day","Req","Prompt","Output","Total","$ USD"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.day} className="border-t border-neutral-800">
                      <td className="px-3 py-2">{r.day}</td>
                      <td className="px-3 py-2">{r.requests}</td>
                      <td className="px-3 py-2">{r.prompt_tokens}</td>
                      <td className="px-3 py-2">{r.output_tokens}</td>
                      <td className="px-3 py-2">{r.total_tokens}</td>
                      <td className="px-3 py-2">${r.price_usd.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 text-xs text-neutral-400">
            Gateway writes signed receipts after each request; this endpoint gives daily aggregates for dashboarding.
          </div>
        </div>
      </section>
    </main>
  );
}
