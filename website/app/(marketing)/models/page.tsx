"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { fetchJson } from "@/lib/http";
import { GATEWAY_BASE } from "@/lib/env";
import { REGIONS } from "@/lib/regions";

type PricingModel = { modelId: string; region: string; per1kTokensCredits: number; ttlSecs?: number | null };

export default function ModelsCatalogPage() {
  const [q, setQ] = useState("");
  const [onlyLive, setOnlyLive] = useState<boolean>(true);
  const [items, setItems] = useState<PricingModel[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const res = await fetchJson<{ updatedAt: string; models: PricingModel[] }>("/v1/pricing/models", { base: GATEWAY_BASE });
      if (res.ok && res.data) setItems(res.data.models || []);
      else setItems([]);
      setLoading(false);
    })();
  }, []);

  const modelGroups = useMemo(() => {
    const byId: Record<string, { modelId: string; regions: string[]; hasLive: boolean }> = {};
    for (const m of items) {
      const key = m.modelId;
      if (!byId[key]) byId[key] = { modelId: key, regions: [], hasLive: false };
      if (!byId[key].regions.includes(m.region)) byId[key].regions.push(m.region);
      if (m.ttlSecs && m.ttlSecs > 0) byId[key].hasLive = true;
    }
    return Object.values(byId).sort((a, b) => a.modelId.localeCompare(b.modelId));
  }, [items]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return modelGroups.filter((m) => {
      if (onlyLive && !m.hasLive) return false;
      if (!needle) return true;
      return m.modelId.toLowerCase().includes(needle);
    });
  }, [q, onlyLive, modelGroups]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="sticky top-0 z-40 backdrop-blur supports-[backdrop-filter]:bg-neutral-950/70 bg-neutral-950/90 border-b border-neutral-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-semibold tracking-tight">GPYou Network</Link>
          <nav className="hidden gap-6 text-sm md:flex">
            <Link href="/playground" className="text-neutral-300 hover:text-white">Playground</Link>
            <Link href="/pricing" className="text-neutral-300 hover:text-white">Pricing</Link>
            <Link href="/docs" className="text-neutral-300 hover:text-white">Docs</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <Breadcrumbs items={[{ href: "/", label: "Home" }, { href: "/models", label: "Models" }]} />
        <section className="mt-4">
          <h1 className="text-2xl font-semibold tracking-tight">Models</h1>
          <p className="mt-2 text-neutral-300">Live catalog of models with active provider bids. No placeholders.</p>

          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models&hellip;" className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-700" />
            <label className="inline-flex items-center gap-2 text-sm text-neutral-300">
              <input type="checkbox" checked={onlyLive} onChange={(e) => setOnlyLive(e.target.checked)} className="h-4 w-4 rounded border-neutral-700 bg-neutral-900" />
              Show only live bids
            </label>
          </div>

          {loading && <div className="mt-3 text-sm text-neutral-400">Loading…</div>}

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((m) => (
              <div key={m.modelId} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-sm font-mono text-neutral-300 break-all">{m.modelId}</div>
                <div className="mt-3 text-xs text-neutral-400">Regions</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.regions.map((r) => (
                    <span key={`${m.modelId}-${r}`} className="rounded bg-neutral-800 px-1.5 py-0.5 text-xs text-neutral-300">{REGIONS[r as keyof typeof REGIONS] || r}</span>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-xs text-neutral-400">{m.hasLive ? "live" : "no active bids"}</span>
                  <Link href={`/playground?model=${encodeURIComponent(m.modelId)}`} className="text-sm text-emerald-300 hover:text-emerald-200">Try in Playground</Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
