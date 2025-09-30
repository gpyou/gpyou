// app/(admin)/admin/providers/page.tsx
"use client";

import { useEffect, useState } from "react";
import { GATEWAY_BASE, RELAY_BASE, setToLS, getFromLS, DEV_API_KEY, DEV_PROVIDER_KEY } from "@/lib/env";
import { fetchJson, withProviderAuth, type JsonResult } from "@/lib/http";
import ResultPanel from "@/app/components/ResultPanel";

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

type StudioRun = { id: string; status: "idle" | "queued" | "running" | "completed" | "errored"; pct: number };

export default function AdminProvidersPage() {
  // Bases and keys (auto-persist on change)
  const [relay, setRelay] = useState(RELAY_BASE);
  const [gateway, setGateway] = useState(GATEWAY_BASE);
  const [apiKey, setApiKey] = useState<string>(getFromLS<string>("admin.apiKey") || DEV_API_KEY);
  const [providerKey, setProviderKey] = useState<string>(getFromLS<string>("admin.providerKey") || DEV_PROVIDER_KEY);
  useEffect(() => { setToLS("admin.relay", relay); }, [relay]);
  useEffect(() => { setToLS("admin.gateway", gateway); }, [gateway]);
  useEffect(() => { setToLS("admin.apiKey", apiKey); }, [apiKey]);
  useEffect(() => { setToLS("admin.providerKey", providerKey); }, [providerKey]);

  const [hb, setHb] = useState({
    provider_id: "00000000-0000-7000-0000-000000000001",
    // Use localhost (hostname) to satisfy Relay URL validation in dev
    provider_url: "http://localhost:8000",
    region: "global",
    capabilities: ["llm"],
    gpus: [{ name: "RTX 4090", vram_gb: 24 }],
    available_vram_gb: 20,
    running_jobs: 0,
    max_concurrency: 4,
    perf_norm: 1.0,
    cache: { base_models: ["qwen2.5:14b"], loras: 0, controlnets: 0 },
    queue_eta_ms: 0,
    models: ["qwen2.5:14b","mistral","llama3.1:8b"],
    p95_ms: 800,
    version: "0.1.0",
  });

  const [relayResult, setRelayResult] = useState<JsonResult | null>(null);
  const [gwResult, setGwResult] = useState<JsonResult | null>(null);
  const [provList, setProvList] = useState<any[] | null>(null);
  const [provErr, setProvErr] = useState<string | null>(null);

  async function sendRelayHeartbeat() {
    const r = await fetchJson("/v1/provider/heartbeat", {
      base: relay,
      method: "POST",
      headers: withProviderAuth({}, providerKey),
      body: hb,
    });
    setRelayResult(r);
  }

  // Gateway provider heartbeat (writes DB row; requires ProviderAuth)
  async function sendGatewayHeartbeat() {
    const r = await fetchJson("/v1/providers/heartbeat", {
      base: gateway,
      method: "POST",
      headers: withProviderAuth({}, providerKey),
      body: {
        version: hb.version,
        capacity: {
          max_parallel: hb.max_concurrency,
          in_use: hb.running_jobs,
        },
        gpus: hb.gpus.map(g => ({ ...g, perf_norm: hb.perf_norm })),
        supports: {
          kinds: hb.capabilities,
          models: hb.models,
        },
      },
    });
    setGwResult(r);
  }

  // Admin provider list (Gateway DB)
  async function loadProviders() {
    setProvErr(null);
    const r = await fetchJson<any[]>(`/v1/admin/providers`, { base: gateway, method: "GET", credentials: "include" });
    if (r.ok && Array.isArray(r.data)) setProvList(r.data!);
    else setProvErr(r.error?.message || r.rawText || `HTTP ${r.status}`);
  }

  // Health checks (optional /readyz)
  const [healthRelay, setHealthRelay] = useState<JsonResult | null>(null);
  const [healthGateway, setHealthGateway] = useState<JsonResult | null>(null);
  async function pingHealth() {
    const [rh, gh] = await Promise.all([
      fetchJson("/readyz", { base: relay, method: "GET" }),
      fetchJson("/readyz", { base: gateway, method: "GET" }),
    ]);
    setHealthRelay(rh);
    setHealthGateway(gh);
  }

  // Studio smoke job (DEV)
  const [run, setRun] = useState<StudioRun>({ id: "", status: "idle", pct: 0 });
  const [studioResult, setStudioResult] = useState<JsonResult | null>(null);
  async function studioSmoke() {
    // Studio API expects kebab-case kinds (e.g., "image-generate")
    const spec = { kind: "image-generate", model: "sdxl-1.0", width: 1024, height: 1024, steps: 30 };
    const r = await fetchJson("/v1/studio/jobs", { base: gateway, method: "POST", headers: { "content-type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) }, body: spec });
    setStudioResult(r);
    setRun({ id: r.ok ? (r.data?.id || "job_" + Math.random().toString(36).slice(2, 8)) : "", status: "queued", pct: 0 });
    // Fake progress if no stream yet
    let pct = 0;
    const timer = setInterval(() => {
      pct = Math.min(100, pct + Math.random() * 20);
      setRun((cur) => ({ ...cur, status: pct >= 100 ? "completed" : "running", pct }));
      if (pct >= 100) clearInterval(timer);
    }, 350);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Providers</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Register a provider with the Relay, and (optionally) update the Gateway provider row if you have a dev provider key seeded.
          </p>

          {/* Bases + Keys */}
          <div className="mt-4 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 md:grid-cols-2">
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Gateway base URL</div>
              <input value={gateway} onChange={(e)=>setGateway(e.target.value)} placeholder="http://127.0.0.1:8787" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Relay base URL</div>
              <input value={relay} onChange={(e)=>setRelay(e.target.value)} placeholder="http://127.0.0.1:9090" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Project API key (Bearer)</div>
              <input value={apiKey} onChange={(e)=>setApiKey(e.target.value)} placeholder="sk_live_..." className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Provider key</div>
              <input value={providerKey} onChange={(e)=>setProviderKey(e.target.value)} placeholder="dev provider key" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            </label>
          </div>

          {/* Health */}
          <div className="mt-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-neutral-200">Health</div>
              <button onClick={pingHealth} className="rounded-md border border-neutral-700 bg-neutral-100/5 px-3 py-1.5 text-xs hover:bg-neutral-100/10">Ping /readyz</button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <ResultPanel title={`Gateway ${gateway}/readyz`} result={healthGateway} />
              <ResultPanel title={`Relay ${relay}/readyz`} result={healthRelay} />
            </div>
          </div>

          {/* Provider list (admin) */}
          <div className="mt-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-200">Providers (Gateway)</h2>
              <button onClick={loadProviders} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh</button>
            </div>
            {provErr && <div className="mt-2 text-sm text-red-400">{provErr}</div>}
            {Array.isArray(provList) && (
              <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-800">
                <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
                  <thead className="bg-neutral-900/60 text-left text-neutral-300">
                    <tr>{["ID","Display","Email","Phone","Status","Devices","Wallet"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {provList!.map((p:any) => (
                      <tr key={p.id} className="border-t border-neutral-800">
                        <td className="px-3 py-2 font-mono text-xs">{p.id}</td>
                        <td className="px-3 py-2">{p.display_name || "—"}</td>
                        <td className="px-3 py-2">{p.email || "—"}</td>
                        <td className="px-3 py-2">{p.phone_e164 || "—"}</td>
                        <td className="px-3 py-2">{p.status}</td>
                        <td className="px-3 py-2">{p.devices}</td>
                        <td className="px-3 py-2 font-mono text-xs">{p.payout_address || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!provList && !provErr && (
              <div className="mt-2 text-sm text-neutral-400">Click Refresh to load.</div>
            )}
          </div>

          {/* Heartbeats */}
          <div className="mt-4 grid gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm">
                <div className="mb-1">Provider ID</div>
                <input value={hb.provider_id} onChange={(e)=>setHb({...hb, provider_id: e.target.value})} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
              </label>
              <label className="text-sm">
                <div className="mb-1">Provider URL</div>
                <input value={hb.provider_url} onChange={(e)=>setHb({...hb, provider_url: e.target.value})} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-sm"><div className="mb-1">Region</div><input value={hb.region} onChange={(e)=>setHb({...hb, region: e.target.value})} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
              <label className="text-sm"><div className="mb-1">Max concurrency</div><input value={hb.max_concurrency} onChange={(e)=>setHb({...hb, max_concurrency: Number(e.target.value)||0})} type="number" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
              <label className="text-sm"><div className="mb-1">Available VRAM (GB)</div><input value={hb.available_vram_gb} onChange={(e)=>setHb({...hb, available_vram_gb: Number(e.target.value)||0})} type="number" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/></label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={sendRelayHeartbeat} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Relay: Send heartbeat</button>
              <button onClick={sendGatewayHeartbeat} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Gateway: Provider heartbeat</button>
              <button onClick={studioSmoke} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">DEV: Submit Studio smoke job</button>
            </div>
            <p className="text-xs text-neutral-400">
              Relay heartbeat registers provider in the in-memory registry used by scheduling; Gateway heartbeat updates provider row & leases (requires ProviderAuth).
            </p>

            <ResultPanel title="Relay Result" result={relayResult} />
            <ResultPanel title="Gateway Result" result={gwResult} />

            {/* Assignments from Gateway heartbeat */}
            {!!(gwResult?.ok && (gwResult.data as any)?.assigned?.length) && (
              <div className="overflow-x-auto rounded-lg border border-neutral-800">
                <table className="w-full min-w-[680px] table-fixed border-collapse text-sm">
                  <thead className="bg-neutral-900/60 text-left text-neutral-300">
                    <tr>{["Lease ID","Job ID","Kind","Model"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {((gwResult!.data as any).assigned as any[]).map((a: any) => (
                      <tr key={a.lease_id} className="border-t border-neutral-800">
                        <td className="px-3 py-2">{a.lease_id}</td>
                        <td className="px-3 py-2">{a.job_id}</td>
                        <td className="px-3 py-2">{a.spec?.kind || ""}</td>
                        <td className="px-3 py-2">{a.spec?.model || ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Studio run status */}
            {run.status !== "idle" && (
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <div className="text-neutral-300">Studio smoke job</div>
                  <div className="text-neutral-400">{run.status} • {Math.round(run.pct)}%</div>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
                  <div className="h-full bg-neutral-300/40" style={{ width: `${run.pct}%` }} />
                </div>
                <ResultPanel title="Studio enqueue" result={studioResult} />
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
