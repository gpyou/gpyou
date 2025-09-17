// app/(provider-dashboard)/provider/nodes/page.tsx
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { RELAY_BASE } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type NodeRow = {
  id: string;
  name: string;
  region: string;
  gpu: string;
  vramGB: number;
  warmModels: number;
  status: "healthy" | "degraded" | "offline";
  pingMs: number;
  runningJobs: number;
  lastHeartbeat: string;
};

export default function ProviderNodesPage() {
  const [rows, setRows] = useState<NodeRow[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetchJson<{ providers: any[] }>("/v1/providers", { base: RELAY_BASE, method: "GET" });
        if (!r.ok || !r.data || !Array.isArray((r.data as any).providers)) {
          return;
        }
        const list = (r.data as any).providers as any[];
        const mapped: NodeRow[] = list.map((p: any) => ({
          id: p.provider_id,
          name: p.provider_url?.replace(/^https?:\/\//, "") || p.provider_id.slice(0,8),
          region: p.region || "global",
          gpu: Array.isArray(p.gpus) && p.gpus.length ? (p.gpus[0].name || "GPU") : "GPU",
          vramGB: Array.isArray(p.gpus) && p.gpus.length ? Number(p.gpus[0].vram_gb || 0) : 0,
          warmModels: Number(p.warm_models || 0),
          status: (p.status as any) || "healthy",
          pingMs: Math.round(Number(p.p95_ms || 0)),
          runningJobs: Number(p.running_jobs || 0),
          lastHeartbeat: new Date((Number(p.last_heartbeat_unix || 0) * 1000) || Date.now()).toISOString(),
        }));
        setRows(mapped);
      } catch {
        // ignore
      }
    })();
  }, []);

  const totals = useMemo(() => {
    const online = rows.filter((r) => r.status !== "offline").length;
    const warm = rows.reduce((a, r) => a + r.warmModels, 0);
    const jobs = rows.reduce((a, r) => a + r.runningJobs, 0);
    return { online, warm, jobs };
  }, [rows]);

  const pill = (txt: string) => (
    <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>
  );

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", nodes: "Nodes" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Nodes</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Live node registry derived from agent heartbeats. See region, GPU, cache warmness, and health.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="Online" value={totals.online} />
            <Stat label="Warm models" value={totals.warm} />
            <Stat label="Running jobs" value={totals.jobs} />
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[780px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["Node", "Region", "GPU", "VRAM", "Warm", "Status", "Ping", "Jobs", "Last HB", ""].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium text-neutral-100">{r.name}</td>
                    <td className="px-4 py-3">{pill(r.region)}</td>
                    <td className="px-4 py-3">{r.gpu}</td>
                    <td className="px-4 py-3">{r.vramGB} GB</td>
                    <td className="px-4 py-3">{r.warmModels}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "healthy" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        r.status === "degraded" ? "bg-amber-900/40 text-amber-300 border border-amber-900" :
                        "bg-neutral-800 text-neutral-300 border border-neutral-700"
                      ].join(" ")}>{r.status}</span>
                    </td>
                    <td className="px-4 py-3">{pill(`${r.pingMs} ms`)}</td>
                    <td className="px-4 py-3">{r.runningJobs}</td>
                    <td className="px-4 py-3">{new Date(r.lastHeartbeat).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">
                      <Link className="text-cyan-300 hover:text-cyan-200" href={`/provider/nodes/${r.id}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            “Warm” = model weights currently resident and ready; scheduler favors cache-warm nodes when possible.
          </p>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold text-neutral-100">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
    </div>
  );
}
