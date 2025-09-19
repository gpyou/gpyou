"use client";

import { useEffect, useState } from "react";

type Summary = {
  epoch: number;
  r_cap_gpy_per_usd: number;
  r_effective_gpy_per_usd: number;
  usd_spend_usd: number;
  rebate_pool_emitted_gpy: number;
  lifetime_gpy: number;
};

type TxItem = {
  id: string;
  epoch: number;
  kind: string;
  amount_gpy: number;
  usd_reference?: number | null;
  created: number; // ms epoch
};

type History = { object: string; data: TxItem[]; has_more: boolean; next_cursor?: string | null };

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch { return null; }
}

export default function AdminRebatesPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hist, setHist] = useState<TxItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await fetchJson<Summary>("/api/rebates/summary");
      if (s) setSummary(s);
      await loadMore(true);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadMore(reset = false) {
    if (loading) return;
    setLoading(true);
    const qs = new URLSearchParams({ limit: "25" });
    if (!reset && cursor) qs.set("cursor", cursor);
    const h = await fetchJson<History>(`/api/rebates/history?${qs.toString()}`);
    if (h) {
      setHist((prev) => (reset ? h.data : prev.concat(h.data)));
      setHasMore(Boolean(h.has_more));
      setCursor(h.next_cursor ?? null);
    }
    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Rebates</h1>
          <p className="mt-2 text-sm text-neutral-400">Weekly rebate rates and your (session user) rebate ledger.</p>

          {/* Summary */}
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Epoch (week)</div>
              <div className="mt-1 text-2xl font-semibold">{summary?.epoch ?? "—"}</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Rebate Pool (GPY this epoch)</div>
              <div className="mt-1 text-2xl font-semibold">{summary ? summary.rebate_pool_emitted_gpy.toFixed(2) : "—"}</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">USD Spend (epoch)</div>
              <div className="mt-1 text-2xl font-semibold">{summary ? "$" + summary.usd_spend_usd.toFixed(2) : "—"}</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Cap (GPY/USD)</div>
              <div className="mt-1 text-2xl font-semibold">{summary ? summary.r_cap_gpy_per_usd.toFixed(4) : "—"}</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Effective Rate (GPY/USD)</div>
              <div className="mt-1 text-2xl font-semibold">{summary ? summary.r_effective_gpy_per_usd.toFixed(4) : "—"}</div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Lifetime GPY (grants)</div>
              <div className="mt-1 text-2xl font-semibold">{summary ? summary.lifetime_gpy.toFixed(4) : "—"}</div>
            </div>
          </div>

          {/* History */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xl font-semibold">Rebate History</h2>
              <button disabled={loading} onClick={() => loadMore(true)} className="rounded-md border border-neutral-700 bg-neutral-100/5 px-3 py-1.5 text-xs hover:bg-neutral-100/10 disabled:opacity-60">Refresh</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    { ["When","Epoch","Kind","Amount (GPY)","USD Ref"].map((h) => (<th key={h} className="px-3 py-2 font-medium">{h}</th>)) }
                  </tr>
                </thead>
                <tbody>
                  {hist.map((t) => (
                    <tr key={t.id} className="border-t border-neutral-800">
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(t.created).toLocaleString()}</td>
                      <td className="px-3 py-2">{t.epoch}</td>
                      <td className="px-3 py-2 capitalize">{t.kind}</td>
                      <td className="px-3 py-2">{t.amount_gpy.toFixed(6)}</td>
                      <td className="px-3 py-2">{t.usd_reference != null ? `$${t.usd_reference.toFixed(2)}` : ""}</td>
                    </tr>
                  ))}
                  {hist.length === 0 && (
                    <tr><td className="px-3 py-6 text-neutral-400" colSpan={5}>No rebate transactions yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {hasMore && (
              <div className="mt-3 flex justify-center">
                <button disabled={loading} onClick={() => loadMore(false)} className="rounded-md border border-neutral-700 bg-neutral-100/5 px-3 py-1.5 text-sm hover:bg-neutral-100/10 disabled:opacity-60">
                  {loading ? "Loading..." : "Load more"}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

