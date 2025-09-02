"use client";

import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Point = { ts: string; tokensIn: number; tokensOut: number; usd: number };
type Limits = { rpm: number; tpm: number; spendCapUSD: number; usedThisMonthUSD: number };

export default function ProjectUsagePage({ params }: { params: { projectId: string } }) {
  const [series, setSeries] = useState<Point[]>([]);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [live, setLive] = useState<{ rpm: number; tps: number }>({ rpm: 0, tps: 0 });

  useEffect(() => {
    // TODO: GET /api/projects/:id/usage?window=30d
    setSeries(
      Array.from({ length: 30 }, (_, i) => ({
        ts: new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10),
        tokensIn: Math.round(200_000 + Math.random() * 80_000),
        tokensOut: Math.round(260_000 + Math.random() * 90_000),
        usd: Math.random() * 8 + 4,
      }))
    );
    // TODO: GET /api/projects/:id/limits
    setLimits({ rpm: 120, tpm: 400_000, spendCapUSD: 100, usedThisMonthUSD: 73.12 });

    // TODO: WS/ SSE live meter (current RPM/ TPS)
    const id = setInterval(() => setLive({ rpm: Math.round(Math.random() * 60), tps: Math.round(Math.random() * 12) }), 1500);
    return () => clearInterval(id);
  }, [params.projectId]);

  const totals = useMemo(() => {
    const tokensIn = series.reduce((a, p) => a + p.tokensIn, 0);
    const tokensOut = series.reduce((a, p) => a + p.tokensOut, 0);
    const usd = series.reduce((a, p) => a + p.usd, 0);
    return { tokensIn, tokensOut, usd };
  }, [series]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", usage: "Usage" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Usage</h1>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="Tokens in (30d)" value={totals.tokensIn.toLocaleString()} />
            <Stat label="Tokens out (30d)" value={totals.tokensOut.toLocaleString()} />
            <Stat label="Spend (30d, est.)" value={`$${totals.usd.toFixed(2)}`} />
          </div>

          {/* Timeseries placeholder */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Timeseries</h2>
            <div className="mt-3 h-36 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400">
              Tokens & spend chart placeholder. {/* TODO hook to /api/projects/:id/usage/timeseries */}
            </div>
          </div>

          {/* Live meter + limits */}
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 lg:col-span-2">
              <h2 className="text-base font-semibold text-neutral-200">Live meter</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <KV k="Requests / min" v={String(live.rpm)} />
                <KV k="Tokens / sec" v={String(live.tps)} />
              </div>
              <p className="mt-3 text-xs text-neutral-500">
                Live meter reflects recent gateway counters; useful for debugging throttling/bursts (a la provider consoles). {/* ref */}
              </p>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">Limits</h2>
              <div className="mt-3 space-y-2 text-sm">
                <div>RPM: <b>{limits?.rpm}</b></div>
                <div>TPM: <b>{limits?.tpm.toLocaleString()}</b></div>
                <div>Spend cap: <b>${limits?.spendCapUSD.toFixed(2)}</b></div>
                <div>Used this month: <b>${limits?.usedThisMonthUSD.toFixed(2)}</b></div>
              </div>
              <p className="mt-3 text-xs text-neutral-500">Set per-project spend/rate limits to control costs & abuse (OpenAI Projects/Anthropic Workspaces). {/* ref */}</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
    </div>
  );
}
function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
      <div className="text-[11px] uppercase tracking-wide text-neutral-500">{k}</div>
      <div className="text-sm text-neutral-200">{v}</div>
    </div>
  );
}
