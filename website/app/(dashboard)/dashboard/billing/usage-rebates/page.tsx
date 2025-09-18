"use client";

import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type RebateTx = { id: string; epoch: number; kind: string; amount_gpy: number; usd_reference?: number; created: number };

export default function UsageRebatesPage() {
  const [summary, setSummary] = useState<{ epoch: number; r_effective_gpy_per_usd: number; lifetime_gpy: number } | null>(null);
  const [rows, setRows] = useState<RebateTx[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  async function load(initial = false) {
    setLoading(true);
    setErr(null);
    try {
      const [sres, hres] = await Promise.all([
        fetch(`/api/rebates/summary`, { cache: "no-store" }),
        fetch(`/api/rebates/history?limit=20${cursor && !initial ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { cache: "no-store" }),
      ]);
      if (!sres.ok) throw new Error(await sres.text());
      if (!hres.ok) throw new Error(await hres.text());
      const sdata = await sres.json();
      setSummary(sdata);
      const hdata = await hres.json();
      const items: RebateTx[] = (hdata.data || []).map((d: any) => ({
        id: d.id,
        epoch: Number(d.epoch),
        kind: String(d.kind),
        amount_gpy: Number(d.amount_gpy || 0),
        usd_reference: d.usd_reference != null ? Number(d.usd_reference) : undefined,
        created: Number(d.created || 0),
      }));
      setHasMore(Boolean(hdata.has_more));
      setCursor(hdata.next_cursor || null);
      setRows((prev) => initial ? items : [...prev, ...items]);
    } catch (e: any) {
      setErr(e?.message || "failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(true); }, []);

  const lifetime = useMemo(() => rows.reduce((a, r) => a + (r.kind === 'grant' ? r.amount_gpy : 0), 0), [rows]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", ["usage-rebates"]: "Usage rebates" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">GPY usage rebates</h1>
          <p className="mt-2 text-sm text-neutral-400">When enabled, a portion of your spend is rebated in GPY each week.</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="Current week rate (GPY/USD)" value={summary ? summary.r_effective_gpy_per_usd.toFixed(4) : (loading ? '—' : '0.0000')} />
            <Stat label="Lifetime rebates (GPY)" value={(summary?.lifetime_gpy ?? lifetime).toLocaleString(undefined, { maximumFractionDigits: 4 })} />
            <Stat label="Epoch" value={summary?.epoch ?? '—'} />
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["When", "Epoch", "Type", "Rebate (GPY)", "USD ref"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{r.created ? new Date(r.created).toLocaleDateString() : ''}</td>
                    <td className="px-4 py-3">{r.epoch}</td>
                    <td className="px-4 py-3">{r.kind}</td>
                    <td className="px-4 py-3">{r.amount_gpy.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                    <td className="px-4 py-3">{r.usd_reference != null ? `$${r.usd_reference.toFixed(2)}` : '—'}</td>
                  </tr>
                ))}
                {!rows.length && !loading && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No rebates yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="mt-4">
            <button disabled={!hasMore || loading} onClick={() => load(false)} className={`rounded-lg border border-neutral-700 px-3 py-2 text-sm ${hasMore ? 'hover:border-neutral-500 hover:bg-neutral-100/10' : 'opacity-50'}`}>{loading ? 'Loading…' : hasMore ? 'Load more' : 'No more'}</button>
            {err && <span className="ml-3 text-sm text-red-400">{err}</span>}
          </div>

          <p className="mt-3 text-xs text-neutral-500">Rebates post after weekly reconciliation. Effective rate caps and budgets adjust weekly.</p>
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
