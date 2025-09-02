// app/(admin)/admin/providers/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function AdminProvidersPage() {
  const [relay, setRelay] = useState("");
  const [gateway, setGateway] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [providerKey, setProviderKey] = useState("");
  useEffect(() => {
    setRelay(getLS("admin.relay", "http://127.0.0.1:9090"));
    setGateway(getLS("admin.gateway", "http://127.0.0.1:8787"));
    setApiKey(getLS("admin.apiKey", ""));
    setProviderKey(getLS("admin.providerKey", ""));
  }, []);

  const [hb, setHb] = useState({
    provider_id: "00000000-0000-7000-0000-000000000001",
    provider_url: "http://127.0.0.1:8000/v1",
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

  async function sendRelayHeartbeat() {
    const r = await fetch(`${relay}/v1/provider/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(providerKey ? { "X-Provider-Key": providerKey } : {}) },
      body: JSON.stringify(hb),
    });
    alert(`Relay heartbeat → ${r.status}`);
  }

  // Gateway provider heartbeat (writes DB row; requires ProviderAuth)
  async function sendGatewayHeartbeat() {
    // NOTE: ProviderAuth expects X-Provider-Key or "Authorization: Provider <key>" and existing provider mapping.
    const r = await fetch(`${gateway}/v1/providers/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(providerKey ? { "X-Provider-Key": providerKey } : {}) },
      body: JSON.stringify({
        lease_ttl_sec: 180,
        available_vram_gb: hb.available_vram_gb,
        running_jobs: hb.running_jobs,
        max_concurrency: hb.max_concurrency,
        perf_norm: hb.perf_norm,
        queue_eta_ms: hb.queue_eta_ms,
        models: hb.models,
        version: hb.version,
      }),
    });
    alert(`Gateway heartbeat → ${r.status}`);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Providers</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Register a provider with the Relay, and (optionally) update the Gateway provider row if you have a dev provider key seeded.
          </p>

          <div className="mt-6 grid gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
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
            </div>
            <p className="text-xs text-neutral-400">
              Relay heartbeat registers provider in the in-memory registry used by scheduling; Gateway heartbeat updates provider row & leases (requires ProviderAuth). 
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
