// app/(admin)/admin/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";

type ApiKeyMeta = { id: string; prefix: string; created_at: string; last_used_at?: string | null };
type CreatedKey = { id: string; prefix: string; secret: string };

type DailyRow = { day: string; requests: number; prompt_tokens: number; output_tokens: number; total_tokens: number; price_usd: number };

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function setLS<T>(k: string, v: T) { localStorage.setItem(k, JSON.stringify(v)); }

export default function AdminHome() {
  const [gateway, setGateway] = useState<string>("");
  const [relay, setRelay] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [providerKey, setProviderKey] = useState<string>("");
  const [region, setRegion] = useState<string>("");
  const devOverrideKey = process.env.NEXT_PUBLIC_DEV_API_KEY || "";
  const isDevEnv = process.env.NODE_ENV !== "production";

  const headers = useMemo(() => {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (apiKey) {
      h["Authorization"] = `Bearer ${apiKey}`;
    } else if (isDevEnv && devOverrideKey) {
      // Global dev convenience: attach dev override if no project key is set.
      h["Authorization"] = `Bearer ${devOverrideKey}`;
    }
    return h;
  }, [apiKey]);

  const save = () => {
    setLS("admin.gateway", gateway);
    setLS("admin.relay", relay);
    setLS("admin.apiKey", apiKey);
    setLS("admin.providerKey", providerKey);
    setLS("admin.region", region);
    alert("Saved.");
  };

  useEffect(() => {
    setGateway(getLS("admin.gateway", process.env.NEXT_PUBLIC_API_BASE ?? "http://127.0.0.1:8787"));
    setRelay(getLS("admin.relay", process.env.NEXT_PUBLIC_SCHEDULER_BASE ?? "http://127.0.0.1:9090"));
    setApiKey(getLS("admin.apiKey", ""));
    setProviderKey(getLS("admin.providerKey", ""));
    setRegion(getLS("admin.region", ""));
  }, []);

  // Health + Models + Daily usage
  const [health, setHealth] = useState<string>("");
  const [models, setModels] = useState<any>(null);
  const [usage, setUsage] = useState<DailyRow[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function checkHealth() {
    setBusy(true);
    try {
      const r = await fetch(`${gateway}/health`, { credentials: "include" });
      setHealth(`${r.status} ${r.ok ? "OK" : "NOT READY"}`);
    } catch (e: any) {
      setHealth(`ERR: ${e?.message || e}`);
    } finally { setBusy(false); }
  }

  async function listModels() {
    setBusy(true);
    try {
      const r = await fetch(`${gateway}/v1/models`, { headers, credentials: "include" });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${r.statusText}${t ? ` — ${t}` : ""}`);
      }
      setModels(await r.json());
    } catch (e) {
      setModels({ error: String(e) });
    } finally { setBusy(false); }
  }

  async function loadUsage() {
    setBusy(true);
    try {
      const h: Record<string, string> = { ...headers };
      if (!apiKey && isDevEnv && devOverrideKey) {
        h["Authorization"] = `Bearer ${devOverrideKey}`;
      }
      const r = await fetch(`${gateway}/v1/usage/daily?days=30`, { headers: h, credentials: "include" });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${r.statusText}${t ? ` — ${t}` : ""}`);
      }
      setUsage(await r.json());
    } catch (e) {
      setUsage(null);
      alert("Failed: " + e);
    } finally { setBusy(false); }
  }

  async function mintKey() {
    setBusy(true);
    try {
      const h: Record<string, string> = { ...headers };
      // Dev convenience: if no API key set, but a DEV override is configured for Gateway,
      // use it to bootstrap the first real API key, then save that key locally.
      if (!apiKey && isDevEnv && devOverrideKey) {
        h["Authorization"] = `Bearer ${devOverrideKey}`;
      } else if (!apiKey) {
        throw new Error("No API key set. Provide a key or configure NEXT_PUBLIC_DEV_API_KEY to bootstrap in dev.");
      }

      const r = await fetch(`${gateway}/v1/api-keys`, { method: "POST", headers: h, credentials: "include" });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${r.statusText}${t ? ` — ${t}` : ""}`);
      }
      const j = (await r.json()) as CreatedKey;
      // Autofill and persist the newly created API key
      setApiKey(j.secret);
      setLS("admin.apiKey", j.secret);
      alert(`Created key (prefix ${j.prefix}). Saved to Project API key.`);
    } catch (e) {
      alert("Failed to create key: " + e);
    } finally { setBusy(false); }
  }

  async function listKeys() {
    setBusy(true);
    try {
      const h: Record<string, string> = { ...headers };
      if (!apiKey && isDevEnv && devOverrideKey) {
        h["Authorization"] = `Bearer ${devOverrideKey}`;
      }
      const r = await fetch(`${gateway}/v1/api-keys`, { headers: h, credentials: "include" });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${r.statusText}${t ? ` — ${t}` : ""}`);
      }
      const j = (await r.json()) as ApiKeyMeta[];
      alert(`Keys:\n${j.map(k => `${k.prefix} • ${k.created_at}${k.last_used_at ? ` (last: ${k.last_used_at})` : ""}`).join("\n")}`);
    } catch (e) {
      alert("Failed to list keys: " + e);
    } finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
          <p className="mt-2 text-sm text-neutral-400">Configure backends, run health checks, and smoke test Gateway/Relay.</p>

          {/* Config */}
          <div className="mt-6 grid gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm">
                <div className="mb-1 text-neutral-300">Gateway base URL</div>
                <input value={gateway} onChange={(e) => setGateway(e.target.value)} placeholder="http://127.0.0.1:8787" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </label>
              <label className="text-sm">
                <div className="mb-1 text-neutral-300">Relay base URL</div>
                <input value={relay} onChange={(e) => setRelay(e.target.value)} placeholder="http://127.0.0.1:9090" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-sm">
                <div className="mb-1 text-neutral-300">Project API key (Bearer)</div>
                <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk_live_..." className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </label>
              <label className="text-sm">
                <div className="mb-1 text-neutral-300">Provider key (optional)</div>
                <input value={providerKey} onChange={(e) => setProviderKey(e.target.value)} placeholder="for Gateway provider ops" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </label>
              <label className="text-sm">
                <div className="mb-1 text-neutral-300">Region (optional)</div>
                <input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="global / eu-central / ..." className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={save} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Save</button>
              <button disabled={busy} onClick={checkHealth} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Gateway health</button>
              <button disabled={busy} onClick={listModels} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">List models</button>
              <button disabled={busy} onClick={loadUsage} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Daily usage</button>
              <button disabled={busy} onClick={mintKey} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Create API key</button>
              <button disabled={busy} onClick={listKeys} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">List API keys</button>
            </div>
            {!!health && <div className="text-sm text-neutral-300">Health: {health}</div>}
            {!!models && (
              <pre className="max-h-72 overflow-auto rounded-lg border border-neutral-800 bg-black/40 p-3 text-xs">
                {JSON.stringify(models, null, 2)}
              </pre>
            )}
            {!!usage && (
              <div className="overflow-x-auto rounded-lg border border-neutral-800">
                <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
                  <thead className="bg-neutral-900/60 text-left text-neutral-300">
                    <tr>{["Day","Req","Prompt","Output","Total","$ USD"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {usage.map((r) => (
                      <tr key={r.day} className="border-t border-neutral-800">
                        <td className="px-3 py-2">{r.day}</td>
                        <td className="px-3 py-2">{r.requests}</td>
                        <td className="px-3 py-2">{r.prompt_tokens}</td>
                        <td className="px-3 py-2">{r.output_tokens}</td>
                        <td className="px-3 py-2">{r.total_tokens}</td>
                        <td className="px-3 py-2">${r.price_usd.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pointers */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 text-sm text-neutral-400">
            <div className="font-medium text-neutral-200">What this tests under the hood</div>
            <ul className="mt-2 list-disc pl-5">
              <li>Models lists via Gateway → vLLM <code>/v1/models</code>.</li>
              <li>Usage rolls up receipts via <code>/v1/usage/daily</code>.</li>
              <li>API keys are created and listed via <code>/v1/api-keys</code>.</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
