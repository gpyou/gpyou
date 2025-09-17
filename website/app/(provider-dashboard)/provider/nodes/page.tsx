// app/(provider-dashboard)/provider/nodes/page.tsx
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { RELAY_BASE } from "@/lib/env";
import { fetchJson } from "@/lib/http";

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
  const [region, setRegion] = useState<string>("");
  const [regions, setRegions] = useState<string[]>([]);
  const [offset, setOffset] = useState<number>(0);
  const [limit] = useState<number>(50);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (opts?: { reset?: boolean }) => {
    setLoading(true);
    setErr(null);
    try {
      const q = new URLSearchParams();
      if (region.trim()) q.set("region", region.trim());
      q.set("offset", String(opts?.reset ? 0 : offset));
      q.set("limit", String(limit));
      const r = await fetchJson<{ providers: any[]; total?: number; offset?: number; limit?: number }>(`/v1/providers?${q.toString()}`, { base: RELAY_BASE, method: "GET" });
      if (!r.ok || !r.data || !Array.isArray((r.data as any).providers)) {
        throw new Error(r.rawText || `HTTP ${r.status}`);
      }
      const data = r.data as any;
      const list: any[] = data.providers || [];
      const mapped: NodeRow[] = list.map((p: any) => ({
        id: p.provider_id,
        name: p.provider_url?.replace(/^https?:\/\//, "") || String(p.provider_id).slice(0,8),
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
      setTotal(Number.isFinite(data.total) ? Number(data.total) : mapped.length);
      // derive suggestions from this page
      const uniq = new Set<string>();
      mapped.forEach((r) => { if (r.region) uniq.add(r.region); });
      setRegions(Array.from(uniq).sort());
      if (opts?.reset) setOffset(0);
    } catch (e: any) {
      setErr(e?.message || "failed to load nodes");
    } finally {
      setLoading(false);
    }
  }, [RELAY_BASE, region, offset, limit]);

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => { load({ reset: true }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [region]);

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

          {/* Filters */}
          <div className="mt-4 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 md:grid-cols-[1fr_120px_120px]">
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Region</div>
              <input
                list="region-list"
                value={region}
                onChange={(e)=>setRegion(e.target.value)}
                placeholder="all regions"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
              <datalist id="region-list">
                {regions.map((r)=>(<option key={r} value={r} />))}
              </datalist>
            </label>
            <div className="flex items-end gap-2 text-sm">
              <button disabled={loading || offset===0} onClick={()=>{ setOffset(Math.max(0, offset - limit)); setTimeout(()=>load(), 0); }} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 hover:bg-neutral-100/10 disabled:opacity-50">Prev</button>
              <button disabled={loading || (offset + rows.length) >= total} onClick={()=>{ setOffset(offset + limit); setTimeout(()=>load(), 0); }} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 hover:bg-neutral-100/10 disabled:opacity-50">Next</button>
            </div>
            <div className="flex items-end justify-end text-xs text-neutral-400">{loading?"Loading…": err? <span className="text-red-400">{err}</span> : `Showing ${rows.length} of ${total}`}</div>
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
