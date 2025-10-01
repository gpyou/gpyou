"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";

type TabKey = "node" | "python" | "curl";

const BRAND = {
  name: "GPYou Network",
  apiBase: "https://api.gpynet.com",
};

const nodeSnippet = (prompt: string) => `import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${BRAND.apiBase}/v1", apiKey: process.env.GPYOU_API_KEY });

const res = await client.chat.completions.create({
  model: "gpy-chat",
  messages: [
    { role: "system", content: "You are a helpful assistant." },
    { role: "user", content: ${JSON.stringify(prompt || "Write a friendly welcome message for new users.")} }
  ],
  stream: false
});

console.log(res.choices[0].message.content);`;

const pythonSnippet = (prompt: string) => `from openai import OpenAI
import os

client = OpenAI(base_url="${BRAND.apiBase}/v1", api_key=os.getenv("GPYOU_API_KEY"))

resp = client.chat.completions.create(
    model="gpy-chat",
    messages=[
        {"role":"system","content":"You are a helpful assistant."},
        {"role":"user","content": ${JSON.stringify(prompt || "Write a friendly welcome message for new users.")}}
    ],
)

print(resp.choices[0].message.content)`;

const curlSnippet = (prompt: string) => `curl ${BRAND.apiBase}/v1/chat/completions \\
  -H "Authorization: Bearer GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpy-chat",
    "messages": [
      {"role":"system","content":"You are a helpful assistant."},
      {"role":"user","content": ${JSON.stringify(prompt || "Write a friendly welcome message for new users.")}}
    ]
  }'`;

export default function PlaygroundPage() {
  const [model, setModel] = useState<string>("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsRemote, setModelsRemote] = useState<string[]>([]);
  const [modelsLocal, setModelsLocal] = useState<string[]>([]);
  const [userPrompt, setUserPrompt] = useState("Write a friendly welcome message for new users.");
  const [isStreaming, setIsStreaming] = useState(false);
  const [assistant, setAssistant] = useState<string | null>(null);
  const [llmJobId, setLlmJobId] = useState<string | null>(null);
  const [llmStatus, setLlmStatus] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("node");
  const [modelsRemote, setModelsRemote] = useState<string[]>([]);
  const [modelsLocal, setModelsLocal] = useState<string[]>([]);
  const currentSource = useMemo(() => {
    if (!model) return "";
    if (modelsRemote.includes(model)) return "Remote";
    if (modelsLocal.includes(model)) return "Local";
    return "";
  }, [model, modelsRemote, modelsLocal]);
  const abortRef = useRef<AbortController | null>(null);

  // Resolve Gateway + API key (dev-friendly):
  // - Gateway base from env.ts (NEXT_PUBLIC_GATEWAY_BASE or localStorage)
  // - API key from localStorage("admin.apiKey") or NEXT_PUBLIC_DEV_API_KEY
  const [gatewayBase, setGatewayBase] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [configError, setConfigError] = useState<string>("");

  useEffect(() => {
    // Pick up model from URL search params if present
    try {
      if (typeof window !== "undefined") {
        const sp = new URLSearchParams(window.location.search);
        const fromQuery = (sp.get("model") || "").trim();
        if (fromQuery) setModel(fromQuery);
      }
    } catch {}

    // Pick up gateway base (static from env.ts)
    setGatewayBase(GATEWAY_BASE);
    // Pick up API key from Admin page storage or dev override
    try {
      const fromLS = typeof window !== "undefined" ? localStorage.getItem("admin.apiKey") : null;
      const parsed = fromLS ? JSON.parse(fromLS) : "";
      const fromEnv = process.env.NEXT_PUBLIC_DEV_API_KEY || "";
      const key = (parsed || fromEnv || "").toString();
      setApiKey(key);
    } catch {}
  }, [GATEWAY_BASE]);

  useEffect(() => {
    if (!gatewayBase || !apiKey) {
      setConfigError("Gateway base URL or API key missing");
      return;
    }
    setConfigError("");
    (async () => {
      try {
        const base = gatewayBase.replace(/\/$/, "");
        // Remote (paid)
        let remote: string[] = [];
        try {
          const pricingUrl = `${base}/v1/pricing/models`;
          const pr = await fetch(pricingUrl, { headers: { Authorization: `Bearer ${apiKey}` } });
          if (pr.ok) {
            const pj = await pr.json();
            const entries: any[] = Array.isArray(pj?.models) ? pj.models : [];
            const live = entries.filter((e: any) => e && typeof e.modelId === 'string' && typeof e.ttlSecs === 'number' && e.ttlSecs > 0);
            remote = Array.from(new Set(live.map((e: any) => e.modelId))).sort();
          }
        } catch {}
        setModelsRemote(remote);
        // Local (free)
        let local: string[] = [];
        try {
          const url = `${base}/v1/models`;
          const r = await fetch(url);
          if (r.ok) {
            const j = await r.json();
            local = Array.isArray(j?.data) ? j.data.map((m: any) => m.id).filter(Boolean) : [];
          }
        } catch {}
        local = Array.from(new Set(local)).sort();
        setModelsLocal(local);
        // Merge
        const merged = Array.from(new Set([...remote, ...local])).sort();
        setModels(merged);
        if (!model && merged.length) setModel(merged[0]);
      } catch {
        setModels([]);
        setModelsRemote([]);
        setModelsLocal([]);
      }
    })();
  }, [gatewayBase, apiKey]);

  // Auto-refresh models periodically and on focus
  useEffect(() => {
    if (!gatewayBase || !apiKey) return;
    const id = setInterval(() => {
      (async () => {
        try {
          const base = gatewayBase.replace(/\/$/, "");
          // Remote
          let remote: string[] = [];
          try {
            const pr = await fetch(`${base}/v1/pricing/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
            if (pr.ok) {
              const pj = await pr.json();
              const entries: any[] = Array.isArray(pj?.models) ? pj.models : [];
              const live = entries.filter((e: any) => e && typeof e.modelId === 'string' && typeof e.ttlSecs === 'number' && e.ttlSecs > 0);
              remote = Array.from(new Set(live.map((e: any) => e.modelId))).sort();
            }
          } catch {}
          // Local
          let local: string[] = [];
          try {
            const r = await fetch(`${base}/v1/models`);
            if (r.ok) {
              const j = await r.json();
              local = Array.isArray(j?.data) ? j.data.map((m: any) => m.id).filter(Boolean) : [];
            }
          } catch {}
          remote = Array.from(new Set(remote)).sort();
          local = Array.from(new Set(local)).sort();
          setModelsRemote(remote);
          setModelsLocal(local);
          const merged = Array.from(new Set([...remote, ...local])).sort();
          setModels(merged);
          if (!model && merged.length) setModel(merged[0]);
        } catch {}
      })();
    }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') setTimeout(() => { /* trigger the same effect */ }, 0); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [gatewayBase, apiKey, model]);

  const code = useMemo(() => {
    if (tab === "node") return nodeSnippet(userPrompt);
    if (tab === "python") return pythonSnippet(userPrompt);
    return curlSnippet(userPrompt);
  }, [tab, userPrompt]);

  async function handleGenerate() {
    if (isStreaming || !gatewayBase || !apiKey) return;
    setAssistant("");
    setIsStreaming(true);
    try {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const url = `${gatewayBase.replace(/\/$/, "")}/v1/chat/completions`;
      const resp = await fetch(url, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify({
          model,
          stream: true,
          max_tokens: 512,
          messages: [
            { role: "system", content: "You are a helpful assistant." },
            { role: "user", content: userPrompt || "Hello!" },
          ],
        }),
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        throw new Error(`${resp.status} ${resp.statusText}${txt ? ` — ${txt}` : ""}`);
      }
      // Read GPY-Job-ID to poll lightweight status
      const jobId = resp.headers.get("GPY-Job-ID");
      if (jobId) {
        setLlmJobId(jobId);
        setLlmStatus("queued");
        (async () => {
          const base = gatewayBase.replace(/\/$/, "");
          const statusUrl = `${base}/v1/llm/jobs/${jobId}`;
          let tries = 0;
          while (tries++ < 120) { // ~2 minutes
            try {
              const r = await fetch(statusUrl, { headers: { Authorization: `Bearer ${apiKey}` }, cache: "no-store" });
              if (r.ok) {
                const j = await r.json();
                const st = String(j?.status || "");
                setLlmStatus(st);
                if (st === "completed" || st === "failed") break;
              }
            } catch {}
            await new Promise(res => setTimeout(res, 1000));
          }
        })();
      }
      const ct = resp.headers.get("content-type") || "";
      if (!resp.body) {
        try {
          const data = await resp.json();
          const content = data?.choices?.[0]?.message?.content || "";
          if (content) setAssistant(content);
        } catch (e) {
          const txt = await resp.text().catch(() => "");
          if (txt) setAssistant(txt);
        }
        stopStream();
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let allRaw = "";
      let gotVisible = false;
      let doneSeen = false;
      const splitEvents = (s: string) => s.split(/\r?\n\r?\n/);
      const splitLines = (s: string) => s.split(/\r?\n/);
      const stripThink = (t: string) => t.replace(/<think>[\s\S]*?<\/think>/g, "");
      const appendVisible = (delta: string) => {
        if (!delta) return;
        setAssistant((prev) => {
          const combined = (prev ?? "") + String(delta);
          // Hide reasoning tags for readability
          return stripThink(combined);
        });
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunkStr = decoder.decode(value);
        buffer += chunkStr;
        allRaw += chunkStr;
        const parts = splitEvents(buffer);
        buffer = parts.pop() || "";
        for (const part of parts) {
          const lines = splitLines(part.trim());
          const dataLines = lines.filter((l) => l.startsWith("data:"));
          if (!dataLines.length) continue;
          const payload = dataLines.map((l) => l.slice(5).trim()).join("\n");
          if (!payload || payload === "[DONE]") { doneSeen = true; break; }
          try {
            const j = JSON.parse(payload);
            const delta = j?.choices?.[0]?.delta?.content
              ?? j?.choices?.[0]?.delta?.text
              ?? j?.delta?.content
              ?? j?.content
              ?? "";
            appendVisible(delta);
            gotVisible = true;
          } catch {
            // Fallback: append raw payload if not JSON
            appendVisible(payload);
            gotVisible = true;
          }
        }
        if (doneSeen) break;
      }
      // Fallback for non-SSE or non-delta responses: try JSON parse of entire body
      if (!gotVisible) {
        try {
          const data = JSON.parse(allRaw);
          const content = data?.choices?.[0]?.message?.content
            ?? data?.choices?.[0]?.text
            ?? "";
          if (content) setAssistant(stripThink(String(content)) || content);
        } catch {
          // Try to extract JSONs from any 'data:' lines
          try {
            const re = /^data:\s*(\{[\s\S]*?\})\s*$/gm;
            let m: RegExpExecArray | null;
            let acc = "";
            // eslint-disable-next-line no-cond-assign
            while ((m = re.exec(allRaw))) {
              try {
                const j = JSON.parse(m[1]);
                const delta = j?.choices?.[0]?.delta?.content
                  ?? j?.choices?.[0]?.delta?.text
                  ?? "";
                if (delta) acc += String(delta);
              } catch {}
            }
            if (acc) setAssistant(stripThink(acc) || acc);
          } catch {}
        }
      }
      stopStream();
    } catch (e: any) {
      setAssistant(`(backend error: ${e?.message || e})`);
      stopStream();
    }
  }

  function stopStream() {
    setIsStreaming(false);
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch {}
      abortRef.current = null;
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      alert("Copied!");
    } catch {
      alert("Press Ctrl/Cmd+C to copy.");
    }
  }

  return (
    <Suspense fallback={<main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100" />}> 
      <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">

      {/* Hero */}
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2">
          <div className="order-2 md:order-1">
            <h1 className="text-3xl font-semibold md:text-4xl">See it in action</h1>
            <p className="mt-4 text-neutral-300">
              Type a prompt, watch it stream back, and copy a ready-to-use snippet. No lock-in, no jargon—just fast,
              private AI that plugs in like OpenAI.
            </p>
            <ul className="mt-5 space-y-2 text-sm text-neutral-400">
              <li>• Drop-in compatible with your existing client libraries</li>
              <li>• Privacy-first: we don’t keep your prompts unless you choose to</li>
              <li>• Fair, usage-based pricing with volume discounts</li>
            </ul>
          </div>

          {/* Chat card */}
          <div className="order-1 md:order-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="mb-3 flex items-center justify-between text-sm text-neutral-400">
                <span>Chat Preview</span>
                <span className="flex items-center gap-2">
                  {gatewayBase && apiKey && (
                    <span className="hidden sm:inline text-xs text-neutral-500">via {new URL(gatewayBase).host}</span>
                  )}
                  <span>{isStreaming ? "Streaming…" : assistant ? "Done" : "Ready"}</span>
                </span>
              </div>

              {/* User message */}
              <div className="rounded-lg border border-neutral-800 bg-neutral-900 p-3 text-sm text-neutral-200">
                <div className="opacity-80">You</div>
                <div className="text-neutral-300 break-words">{userPrompt}</div>
              </div>

              {/* Assistant message */}
              <div className="mt-3 rounded-lg border border-neutral-800 bg-neutral-900 p-3 text-sm">
                <div className="opacity-80">GPYou</div>
                <div className="mt-1 text-neutral-300 min-h-10 whitespace-pre-wrap">
                  {assistant ? assistant : isStreaming ? (
                    <span className="animate-pulse">Thinking…</span>
                  ) : (
                    <span className="text-neutral-500">Press “Generate” to preview a response.</span>
                  )}
                </div>
                {llmJobId && (
                  <div className="mt-2 text-[11px] text-neutral-500">
                    Job <span className="font-mono text-neutral-300">{llmJobId}</span> · Status: <span className="font-medium">{llmStatus || '—'}</span>
                  </div>
                )}
              </div>

              {/* Prompt input */}
              <div className="mt-4 flex gap-2">
                <input
                  value={userPrompt}
                  onChange={(e) => setUserPrompt(e.target.value)}
                  className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none placeholder:text-neutral-500 focus:border-neutral-700"
                  placeholder="Ask anything…"
                />
                <button
                  onClick={isStreaming ? stopStream : handleGenerate}
                  disabled={isStreaming || !gatewayBase || !apiKey || !model}
                  className="rounded-xl bg-[var(--c-copper)] px-4 py-2 text-sm font-medium text-neutral-900 hover:brightness-95 disabled:opacity-50"
                >
                  {isStreaming ? "Stop" : "Generate"}
                </button>
              </div>

              {/* Model selection */}
              {models.length > 0 ? (
                <div className="mt-2">
                  <div className="flex items-center justify-between">
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300"
                    >
                      {modelsRemote.length > 0 && (
                        <optgroup label="Remote (Paid)">
                          {modelsRemote.map((m) => (
                            <option key={`r-${m}`} value={m} className="bg-neutral-900">{m}</option>
                          ))}
                        </optgroup>
                      )}
                      {modelsLocal.length > 0 && (
                        <optgroup label="Local (Free)">
                          {modelsLocal.map((m) => (
                            <option key={`l-${m}`} value={m} className="bg-neutral-900">{m}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    {currentSource && (
                      <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${currentSource === 'Remote' ? 'bg-cyan-600/20 text-cyan-300' : 'bg-emerald-600/20 text-emerald-300'}`}>
                        {currentSource === 'Remote' ? 'Remote' : 'Local'}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-[11px] text-neutral-500">No active models found.</div>
              )}

              {!!configError && (
                <div className="mt-2 text-[11px] text-red-400">{configError}</div>
              )}

              {/* Quick stats (friendly wording) */}
              <div className="mt-4 grid grid-cols-3 gap-2 text-xs text-neutral-400">
                <div className="rounded border border-neutral-800 bg-neutral-900 p-2 text-center">Fast replies</div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-2 text-center">Pay as you go</div>
                <div className="rounded border border-neutral-800 bg-neutral-900 p-2 text-center">Private by default</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Code snippets */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-6xl">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-semibold">Copy-paste to your app</h2>
            <button
              onClick={() => copy(code)}
              className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
            >
              Copy snippet
            </button>
          </div>

          {/* Tabs */}
          <div className="mt-4 flex gap-2 text-sm">
            {[
              ["node", "Node.js"],
              ["python", "Python"],
              ["curl", "cURL"],
            ].map(([k, label]) => {
              const active = tab === (k as TabKey);
              return (
                <button
                  key={k}
                  onClick={() => setTab(k as TabKey)}
                  className={[
                    "rounded-lg border px-3 py-1.5",
                    active
                      ? "border-[var(--c-verdigris)] bg-neutral-900 text-neutral-100"
                      : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-900/70",
                  ].join(" ")}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Code block */}
          <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <pre className="overflow-x-auto text-sm leading-6 text-neutral-200">
{code}
            </pre>
          </div>

          {/* Helper footer */}
          <div className="mt-3 text-xs text-neutral-500">
            Works with the same OpenAI client libraries you already use. Set{" "}
            <code className="rounded bg-neutral-900 px-1 py-0.5">baseURL</code> to{" "}
            <code className="rounded bg-neutral-900 px-1 py-0.5">{BRAND.apiBase}/v1</code> and your{" "}
            <code className="rounded bg-neutral-900 px-1 py-0.5">GPYOU_API_KEY</code>.
          </div>
        </div>
      </section>
      </main>
    </Suspense>
  );
}
