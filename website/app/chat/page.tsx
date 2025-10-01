"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";

type LlmJob = {
  id: string;
  model: string;
  status: string;
  created_at: string;
  completed_at?: string | null;
  spec: any;
};

function extractPreview(spec: any): string {
  try {
    const msgs = Array.isArray(spec?.messages) ? spec.messages : [];
    const user = msgs.filter((m: any) => m?.role === "user").map((m: any) => String(m?.content || ""));
    return user.slice(-1)[0] || "";
  } catch {
    return "";
  }
}

export default function ChatSessionsPage() {
  const [gatewayBase, setGatewayBase] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [jobs, setJobs] = useState<LlmJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<LlmJob | null>(null);

  useEffect(() => {
    setGatewayBase(GATEWAY_BASE);
    try {
      const fromLS = typeof window !== "undefined" ? localStorage.getItem("admin.apiKey") : null;
      const parsed = fromLS ? JSON.parse(fromLS) : "";
      const fromEnv = process.env.NEXT_PUBLIC_DEV_API_KEY || "";
      setApiKey((parsed || fromEnv || "").toString());
    } catch {}
  }, []);

  async function load() {
    if (!gatewayBase || !apiKey) { setError("Gateway base URL or API key missing"); return; }
    setLoading(true); setError("");
    try {
      const url = `${gatewayBase.replace(/\/$/, "")}/v1/llm/jobs?limit=200`;
      const r = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, cache: "no-store" });
      if (!r.ok) throw new Error(`${r.status}`);
      const j = await r.json();
      const arr: LlmJob[] = Array.isArray(j) ? j : [];
      setJobs(arr);
      if (!selected && arr.length) setSelected(arr[0]);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally { setLoading(false); }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [gatewayBase, apiKey]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return jobs;
    return jobs.filter((j) => {
      const prev = extractPreview(j.spec).toLowerCase();
      return j.model.toLowerCase().includes(needle) || prev.includes(needle) || j.id.toLowerCase().includes(needle);
    });
  }, [jobs, q]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Chat Sessions</h1>
          <p className="mt-2 text-sm text-neutral-400">Recent chat completions for your API key’s project. Search by model or message preview.</p>

          <div className="mt-4 flex items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm" />
            <button onClick={load} disabled={loading} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh</button>
          </div>
          {!!error && <div className="mt-2 text-xs text-rose-300">{error}</div>}

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
              {filtered.map((j) => (
                <button key={j.id} onClick={() => setSelected(j)} className={`w-full px-3 py-2 text-left hover:bg-neutral-900 ${selected?.id === j.id ? "bg-neutral-900" : ""}`}>
                  <div className="text-sm font-medium text-neutral-100 break-all">{j.model}</div>
                  <div className="text-xs text-neutral-500">{new Date(j.created_at).toLocaleString()}</div>
                  <div className="mt-1 line-clamp-2 text-sm text-neutral-300">{extractPreview(j.spec)}</div>
                </button>
              ))}
              {!filtered.length && <div className="p-3 text-sm text-neutral-400">No sessions found.</div>}
            </div>
            <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
              {!selected && <div className="text-sm text-neutral-400">Select a session.</div>}
              {selected && (
                <div className="space-y-2">
                  <div className="text-sm font-semibold break-all">{selected.model}</div>
                  <div className="text-xs text-neutral-500">{new Date(selected.created_at).toLocaleString()} · {selected.status}</div>
                  <pre className="max-h-[60vh] overflow-auto rounded-lg border border-neutral-800 bg-black/30 p-3 text-xs">{JSON.stringify(selected.spec, null, 2)}</pre>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

