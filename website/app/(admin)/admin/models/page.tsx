// app/(admin)/admin/models/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";

type ChatResp = any;

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function AdminModelsPage() {
  const [gateway, setGateway] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [models, setModels] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("In one short sentence, what is GPYou Network?");
  const [stream, setStream] = useState(true);
  const [result, setResult] = useState<ChatResp | null>(null);

  const headers = useMemo(() => {
    const h: Record<string,string> = { "content-type": "application/json" };
    if (apiKey) h["Authorization"] = `Bearer ${apiKey}`;
    return h;
  }, [apiKey]);

  useEffect(() => {
    setGateway(getLS("admin.gateway", "http://127.0.0.1:8787"));
    setApiKey(getLS("admin.apiKey", ""));
  }, []);

  useEffect(() => {
    if (gateway) loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, apiKey]);

  async function loadModels() {
    setBusy(true);
    try {
      const r = await fetch(`${gateway}/v1/models`, { headers, credentials: "include" });
      const j = await r.json();
      setModels(j);
      const ids = Array.isArray(j?.data) ? j.data.map((m: any) => m.id).filter(Boolean) : [];
      if (!model && ids.length) setModel(ids[0]);
    } catch (e) { setModels({ error: String(e) }); }
    finally { setBusy(false); }
  }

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
      const resp = await fetch(`${gateway}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), credentials: "include" });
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
      const r = await fetch(`${gateway}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), credentials: "include" });
      setResult(await r.json());
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Models</h1>
          <p className="mt-2 text-sm text-neutral-400">List vLLM models via Gateway and run a chat completion test. (Scheduler hedging is auto-used if configured.)</p>

          <div className="mt-6 flex flex-wrap gap-2">
            <button onClick={loadModels} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh models</button>
          </div>

          {!!models && (
            <pre className="mt-4 max-h-80 overflow-auto rounded-lg border border-neutral-800 bg-black/40 p-3 text-xs">{JSON.stringify(models, null, 2)}</pre>
          )}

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
