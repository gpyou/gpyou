// app/(admin)/admin/models/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchJson, withProviderAuth } from "@/lib/http";
import { GATEWAY_BASE } from "@/lib/env";

type ChatResp = any;

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function setLS<T>(k: string, v: T) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

type InstalledModelItem = { name: string; path: string; bytes: number; meta?: any };

export default function AdminModelsPage() {
  const [gateway, setGateway] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [models, setModels] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("In one short sentence, what is GPYou Network?");
  const [stream, setStream] = useState(true);
  const [result, setResult] = useState<ChatResp | null>(null);

  // Provider auth for local-installed models
  const [providerKey, setProviderKey] = useState<string>("");
  const [installed, setInstalled] = useState<InstalledModelItem[] | null>(null);
  const [installedErr, setInstalledErr] = useState<string | null>(null);
  const [installedBusy, setInstalledBusy] = useState(false);

  const headers = useMemo(() => {
    const h: Record<string,string> = { "content-type": "application/json" };
    if (apiKey) h["Authorization"] = `Bearer ${apiKey}`;
    return h;
  }, [apiKey]);

  useEffect(() => {
    setGateway(getLS("admin.gateway", GATEWAY_BASE));
    setApiKey(getLS("admin.apiKey", ""));
    setProviderKey(getLS("admin.providerKey", ""));
  }, []);

  useEffect(() => { setLS("admin.gateway", gateway || GATEWAY_BASE); }, [gateway]);
  useEffect(() => { setLS("admin.apiKey", apiKey || ""); }, [apiKey]);
  useEffect(() => { setLS("admin.providerKey", providerKey || ""); }, [providerKey]);

  useEffect(() => {
    if (gateway) loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, apiKey]);

  async function loadModels() {
    setBusy(true);
    try {
      const r = await fetch(`${gateway}/v1/models`, { headers });
      const j = await r.json();
      setModels(j);
      const ids = Array.isArray(j?.data) ? j.data.map((m: any) => m.id).filter(Boolean) : [];
      if (!model && ids.length) setModel(ids[0]);
    } catch (e) { setModels({ error: String(e) }); }
    finally { setBusy(false); }
  }

  async function loadInstalled() {
    setInstalledBusy(true);
    setInstalledErr(null);
    const res = await fetchJson<InstalledModelItem[]>("/v1/providers/models", {
      base: gateway || GATEWAY_BASE,
      headers: withProviderAuth({}, providerKey),
    });
    if (res.ok && res.data) setInstalled(res.data);
    else setInstalledErr(res.error?.message || res.rawText || `HTTP ${res.status}`);
    setInstalledBusy(false);
  }

  useEffect(() => {
    if (providerKey && gateway) loadInstalled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerKey, gateway]);

  async function runChat() {
    setResult(null);
    const body = {
      model,
      messages: [{ role: "user", content: prompt }],
      stream,
      max_tokens: 128,
      temperature: 0.2,
    };
    if (stream) {
      // Stream Server-Sent Events or chunked; just accumulate text chunks
      const resp = await fetch(`${gateway}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
      const reader = resp.body?.getReader();
      const dec = new TextDecoder();
      let text = "";
      if (!reader) { setResult(await resp.json()); return; }
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        text += dec.decode(value);
        setResult(text);
      }
    } else {
      const r = await fetch(`${gateway}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
      setResult(await r.json());
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Models</h1>
          <p className="mt-2 text-sm text-neutral-400">List vLLM models via Gateway and run a chat completion test. Also inspect installed local models (Provider auth).</p>

          {/* Connection & keys */}
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <label className="text-sm">Gateway base URL
              <input value={gateway} onChange={(e) => setGateway(e.target.value)} placeholder="http://127.0.0.1:8787" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </label>
            <label className="text-sm">API key (Bearer)
              <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk_dev_..." className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </label>
            <label className="text-sm">Provider key (X-Provider-Key)
              <input value={providerKey} onChange={(e) => setProviderKey(e.target.value)} placeholder="pk_dev_..." className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </label>
          </div>

          {/* vLLM models */}
          <div className="mt-6 flex flex-wrap gap-2">
            <button onClick={loadModels} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh vLLM models</button>
          </div>
          {!!models && (
            <pre className="mt-3 max-h-80 overflow-auto rounded-lg border border-neutral-800 bg-black/40 p-3 text-xs">{JSON.stringify(models, null, 2)}</pre>
          )}

          {/* Installed local models (provider) */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Installed local models</h2>
              <button onClick={loadInstalled} disabled={!providerKey || installedBusy} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-xs text-neutral-200 transition hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60">Refresh</button>
            </div>
            {!providerKey && <div className="mt-2 text-xs text-neutral-500">Enter a provider key above to load installed models.</div>}
            {installedBusy && <div className="mt-2 text-xs text-neutral-500">Loading…</div>}
            {installedErr && <div className="mt-2 rounded-md border border-rose-900 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">{installedErr}</div>}
            {installed && installed.length === 0 && <div className="mt-2 text-sm text-neutral-400">No models found.</div>}
            {installed && installed.length > 0 && (
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {installed.map((m) => (
                  <div key={m.path} className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                    <div className="text-sm font-medium text-neutral-100">{m.name}</div>
                    <div className="text-xs text-neutral-500">{m.path}</div>
                    <div className="text-xs text-neutral-500">{(m.bytes / 1e9).toFixed(2)} GB</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat test */}
          <div className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 md:grid-cols-[1fr,140px,120px]">
              {Array.isArray(models?.data) && models.data.length ? (
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                >
                  {models.data.map((m: any) => (
                    <option key={m.id} value={m.id} className="bg-neutral-950">
                      {m.id}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="model id (e.g., qwen2.5:14b)"
                  className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                />
              )}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} /> Stream</label>
              <button disabled={busy} onClick={runChat} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Run</button>
            </div>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="h-28 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm" />
            {!!result && (
              <pre className="max-h-80 overflow-auto rounded-lg border border-neutral-800 bg-black/40 p-3 text-xs">{typeof result === "string" ? result : JSON.stringify(result, null, 2)}</pre>
            )}
          </div>

          <div className="mt-6 text-xs text-neutral-400">
            Gateway proxies <code>/v1/models</code> to vLLM and records receipts for chat calls (idempotency for non-stream). Hedging uses the Relay when configured. 
          </div>
        </div>
      </section>
    </main>
  );
}
