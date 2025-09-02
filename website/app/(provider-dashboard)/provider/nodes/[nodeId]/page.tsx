// app/(provider-dashboard)/provider/nodes/[nodeId]/page.tsx
"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type NodeDetail = {
  id: string;
  name: string;
  region: string;
  gpu: string;
  vramGB: number;
  driver: string;
  cuda: string;
  status: "healthy" | "degraded" | "offline";
  pingMs: number;
  runningJobs: number;
  warm: string[]; // model ids
  diskCacheGB: number;
  loadPct: number;
  lastHeartbeat: string;
};

export default function ProviderNodeDetailPage({ params }: { params: { nodeId: string } }) {
  const [n, setN] = useState<NodeDetail | null>(null);

  useEffect(() => {
    // TODO: wire to /api/provider/nodes/:id
    setN({
      id: params.nodeId,
      name: "workstation-4090",
      region: "us-east",
      gpu: "RTX 4090",
      vramGB: 24,
      driver: "550.107",
      cuda: "12.3",
      status: "healthy",
      pingMs: 52,
      runningJobs: 1,
      warm: ["gpt-small-8b", "clip-vit-l/14", "sdxl-turbo"],
      diskCacheGB: 128,
      loadPct: 63,
      lastHeartbeat: new Date().toISOString(),
    });
  }, [params.nodeId]);

  if (!n) {
    return <main className="min-h-screen bg-neutral-950 text-neutral-100"><div className="p-6">Loading…</div></main>;
  }

  const badge = (txt: string) => <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", nodes: "Nodes", [n.id]: n.name }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{n.name}</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">Detailed health, cache, and runtime info for this node.</p>

          {/* Top facts */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Region" value={n.region} />
            <Fact label="GPU" value={n.gpu} />
            <Fact label="VRAM" value={`${n.vramGB} GB`} />
            <Fact label="Status" value={n.status} />
          </div>

          {/* Health */}
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 lg:col-span-2">
              <h2 className="text-base font-semibold text-neutral-200">Health</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <KV k="Ping" v={`${n.pingMs} ms`} />
                <KV k="Running jobs" v={String(n.runningJobs)} />
                <KV k="Load" v={`${n.loadPct}%`} />
                <KV k="Driver" v={n.driver} />
                <KV k="CUDA" v={n.cuda} />
                <KV k="Last heartbeat" v={new Date(n.lastHeartbeat).toLocaleString()} />
              </div>
              <div className="mt-4 h-28 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400">
                {/* Chart placeholder */}
                <div>p95 latency & throughput sparklines (mock)</div>
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">Cache</h2>
              <div className="mt-2 text-sm text-neutral-300">
                Disk cache: {n.diskCacheGB} GB<br />
                Warm models:
                <div className="mt-2 flex flex-wrap gap-1">
                  {n.warm.map((m) => <span key={m} className="rounded border border-neutral-700 bg-neutral-950 px-2 py-0.5 text-xs">{m}</span>)}
                </div>
              </div>
            </div>
          </div>

          {/* Controls (placeholder) */}
          <div className="mt-6 flex flex-wrap gap-3">
            <button disabled className="rounded-lg border border-neutral-800 px-3 py-2 text-sm text-neutral-400">Drain node (coming soon)</button>
            <button disabled className="rounded-lg border border-neutral-800 px-3 py-2 text-sm text-neutral-400">Restart agent</button>
            <button disabled className="rounded-lg border border-neutral-800 px-3 py-2 text-sm text-neutral-400">Pin model</button>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Health & cache reflect scheduler registry populated by agent heartbeats and runtime signals.
          </p>
        </div>
      </section>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold text-neutral-100">{value}</div>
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
