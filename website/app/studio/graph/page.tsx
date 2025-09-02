"use client";

import { useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function GraphPage() {
  const [json, setJson] = useState<string>('{"nodes":[],"edges":[]}');
  const [error, setError] = useState<string | null>(null);

  function validate() {
    try {
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON");
      setError(null);
      alert("Graph looks syntactically valid. (Server will validate node whitelist.)");
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", graph: "Graph" }} />
          <h1 className="mt-3 text-2xl font-semibold">Graph editor (preview)</h1>
          <p className="mt-2 text-sm text-neutral-400">Paste a Comfy-style graph; server will clamp params and validate allowed node types. </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">Graph JSON</div>
              <textarea value={json} onChange={(e) => setJson(e.target.value)} className="mt-1 h-[360px] w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 font-mono text-sm" />
              <div className="mt-3 flex gap-2">
                <button onClick={validate} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Validate</button>
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Run</button>
              </div>
              {error && <div className="mt-2 rounded-md border border-red-800/60 bg-red-950/30 p-2 text-xs text-red-200">{error}</div>}
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Result</div>
              <div className="mt-2 h-[360px] w-full rounded-xl border border-neutral-800 bg-neutral-950" />
              <p className="mt-2 text-xs text-neutral-500">Progress streams via SSE/WebSockets with previews and steps/segments. </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
