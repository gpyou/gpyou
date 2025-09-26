// app/(provider-dashboard)/provider/page.tsx
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import Metric from "@/app/components/ui/Metric";
import { Cpu, Gauge, Coins, Settings } from "lucide-react";

type Summary = {
  nodesOnline: number;
  cacheHitRatePct: number;
  p95LatencyMs: number;
  uptime24hPct: number;
  epochEarningsUSD: number;
};

export default function ProviderHomePage() {
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    // TODO: wire to provider-dashboard summary endpoint
    // fetch("/api/provider/summary").then(r => r.json()).then(setSummary).catch(()=>{});
    setSummary({
      nodesOnline: 2,
      cacheHitRatePct: 71,
      p95LatencyMs: 540,
      uptime24hPct: 99.4,
      epochEarningsUSD: 38.75,
    });
  }, []);

  const cards = useMemo(() => {
    const s = summary ?? {
      nodesOnline: 0,
      cacheHitRatePct: 0,
      p95LatencyMs: 0,
      uptime24hPct: 0,
      epochEarningsUSD: 0,
    };
    return [
      { label: "Nodes online", value: s.nodesOnline },
      { label: "Cache hit rate", value: `${s.cacheHitRatePct}%`, hint: "Higher hit rate = lower cold-start time." },
      { label: "p95 latency", value: `${s.p95LatencyMs} ms`, hint: "Measured at gateway for your jobs." },
      { label: "Uptime (24h)", value: `${s.uptime24hPct}%` },
      { label: "Current epoch (est.)", value: `$${s.epochEarningsUSD.toFixed(2)}`, hint: "USD estimate; finalized at claim." },
    ];
  }, [summary]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">Overview</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Live view of your nodes, performance, and earnings. Data comes from heartbeats, job receipts, and claims.
          </p>

          {/* Top metrics */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((c) => (
              <Metric key={c.label} label={c.label} value={c.value} hint={c.hint} />
            ))}
          </div>

          {/* Quick links */}
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Tile href="/provider/nodes" icon={<Cpu className="h-5 w-5" /> } title="Nodes" desc="Health, warm caches, jobs" />
            <Tile href="/provider/earnings" icon={<Coins className="h-5 w-5" /> } title="Earnings" desc="Per-epoch totals & multipliers" />
            <Tile href="/provider/claims" icon={<Gauge className="h-5 w-5" /> } title="Claims" desc="Weekly claims & proof links" />
            <Tile href="/provider/models" icon={<Settings className="h-5 w-5" /> } title="Models" desc="Install & manage local models" />
            <Tile href="/provider/settings" icon={<Settings className="h-5 w-5" /> } title="Settings" desc="Wallets & notifications" />
          </div>

          {/* Region health (mock) */}
          <div className="mt-10 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-200">Region health</h2>
              <Link href="/status" className="text-sm text-cyan-300 hover:text-cyan-200">Open Status</Link>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { region: "US East", p95: "520 ms", uptime: "99.97%", warm: "72%" },
                { region: "US West", p95: "560 ms", uptime: "99.95%", warm: "65%" },
                { region: "EU West", p95: "600 ms", uptime: "99.98%", warm: "70%" },
              ].map((r) => (
                <div key={r.region} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm font-medium">{r.region}</div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-sm text-neutral-300">
                    <div><div className="text-neutral-500">p95</div>{r.p95}</div>
                    <div><div className="text-neutral-500">Uptime</div>{r.uptime}</div>
                    <div><div className="text-neutral-500">Warm</div>{r.warm}</div>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-neutral-500">Latency & warmness reflect scheduler/gateway signals; your nodes are weighted by health and cache warmth.</p>
          </div>
        </div>
      </section>
    </main>
  );
}

function Tile({ href, icon, title, desc }: { href: string; icon: React.ReactNode; title: string; desc: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:border-neutral-700 hover:bg-neutral-900/60">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-900">
          {icon}
        </div>
        <div>
          <div className="font-medium">{title}</div>
          <div className="text-sm text-neutral-400">{desc}</div>
        </div>
      </div>
    </Link>
  );
}
