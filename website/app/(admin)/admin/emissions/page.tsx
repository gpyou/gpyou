// app/(admin)/admin/emissions/page.tsx
"use client";

import { useState } from "react";

export default function AdminEmissionsPage() {
  const [weeklyPool, setWeeklyPool] = useState<number>(1_000_000); // GPY
  const [providerShare, setProviderShare] = useState<number>(0.85);
  const [growthShare, setGrowthShare] = useState<number>(0.10);
  const [treasuryShare, setTreasuryShare] = useState<number>(0.05);

  const prov = weeklyPool * providerShare;
  const growth = weeklyPool * growthShare;
  const tres = weeklyPool * treasuryShare;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Emissions (preview)</h1>
          <p className="mt-2 text-sm text-neutral-400">Sketch weekly GPY emissions. TODO: connect to the backend/chain once finalized.</p>

          <div className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-4">
            <label className="text-sm"><div className="mb-1">Weekly pool (GPY)</div><input type="number" value={weeklyPool} onChange={(e)=>setWeeklyPool(Number(e.target.value)||0)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
            <label className="text-sm"><div className="mb-1">Providers %</div><input type="number" step="0.01" value={providerShare} onChange={(e)=>setProviderShare(Number(e.target.value)||0)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
            <label className="text-sm"><div className="mb-1">Growth %</div><input type="number" step="0.01" value={growthShare} onChange={(e)=>setGrowthShare(Number(e.target.value)||0)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
            <label className="text-sm"><div className="mb-1">Treasury %</div><input type="number" step="0.01" value={treasuryShare} onChange={(e)=>setTreasuryShare(Number(e.target.value)||0)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
          </div>

          <div className="mt-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 text-sm">
            <div>Providers: <span className="font-mono">{prov.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span> GPY</div>
            <div>Growth: <span className="font-mono">{growth.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span> GPY</div>
            <div>Treasury: <span className="font-mono">{tres.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span> GPY</div>
          </div>
        </div>
      </section>
    </main>
  );
}
