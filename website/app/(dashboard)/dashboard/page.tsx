"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Summary = {
  creditsUSD: number;
  projects: number;
  usageUSD30d: number;
  tokens30d: number;
  regionHealth: Array<{ region: string; p95ms: number; uptime: number; warm: number }>;
};

export default function DashboardHomePage() {
  const [s, setS] = useState<Summary | null>(null);
  const [loadingBal, setLoadingBal] = useState(true);
  const [balErr, setBalErr] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/billing/summary", { cache: "no-store" });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        setS({
          creditsUSD: data.creditsUSD,
          projects: 0,
          usageUSD30d: 0,
          tokens30d: 0,
          regionHealth: [],
        });
      } catch (e: any) {
        setBalErr(e?.message || "failed to load");
        setS({ creditsUSD: 0, projects: 0, usageUSD30d: 0, tokens30d: 0, regionHealth: [] });
      } finally {
        setLoadingBal(false);
      }
    }
    load();
  }, []);

  const cards = useMemo(() => {
    const d = s ?? { creditsUSD: 0, projects: 0, usageUSD30d: 0, tokens30d: 0, regionHealth: [] };
    return [
      {
        label: "Credits balance",
        value: loadingBal ? "Loading..." : balErr ? "Error" : `$${d.creditsUSD.toFixed(2)}`,
      },
      { label: "Projects", value: d.projects },
      { label: "30-day spend (est.)", value: `$${d.usageUSD30d.toFixed(2)}` },
      { label: "30-day tokens", value: d.tokens30d.toLocaleString() },
    ];
  }, [s, loadingBal, balErr]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">Overview</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Track usage, health, and billing at a glance. Manage projects, keys, limits, and webhooks.
          </p>

          {/* Top metrics */}
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((c) => (
              <div key={c.label} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-2xl font-semibold">{c.value}</div>
                <div className="mt-1 text-sm text-neutral-400">{c.label}</div>
              </div>
            ))}
          </div>

          {/* Usage sparkline placeholder */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-200">Usage (last 30 days)</h2>
              <Link href="/dashboard/billing" className="text-sm text-cyan-300 hover:text-cyan-200">Billing</Link>
            </div>
            <div className="mt-3 h-32 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400">
              Chart placeholder (tokens & spend). {/* TODO: hook to /api/usage timeseries */}
            </div>
          </div>

          {/* Region health */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-200">Region health</h2>
              <Link href="/status" className="text-sm text-cyan-300 hover:text-cyan-200">Open Status</Link>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(s?.regionHealth ?? []).map((r) => (
                <div key={r.region} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm font-medium">{r.region}</div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-sm text-neutral-300">
                    <div><div className="text-neutral-500">p95</div>{r.p95ms} ms</div>
                    <div><div className="text-neutral-500">Uptime</div>{r.uptime}%</div>
                    <div><div className="text-neutral-500">Warm</div>{r.warm}%</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick links */}
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Tile href="/dashboard/projects" title="Projects" desc="Keys, limits, logs, webhooks" />
            <Tile href="/dashboard/billing" title="Billing" desc="Plan, credits, invoices" />
            <Tile href="/dashboard/receipts" title="Receipts" desc="Signed usage receipts" />
            <Tile href="/dashboard/onchain/payouts" title="On-chain" desc="Merkle claims & emissions" />
          </div>

          <p className="mt-4 text-xs text-neutral-500">
            Projects provide isolated API keys, spend/rate limits, and member roles (inspired by OpenAI “Projects”). {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}

function Tile({ href, title, desc }: { href: string; title: string; desc: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:border-neutral-700 hover:bg-neutral-900/60">
      <div className="font-medium">{title}</div>
      <div className="text-sm text-neutral-400">{desc}</div>
    </Link>
  );
}
