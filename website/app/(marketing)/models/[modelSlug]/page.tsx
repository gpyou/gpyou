"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { fetchJson } from "@/lib/http";
import { GATEWAY_BASE } from "@/lib/env";
import { REGIONS } from "@/lib/regions";

type Params = { params: { modelSlug: string } };
type PricingResp = { updatedAt: string; models: { modelId: string; region: string; per1kTokensCredits: number; ttlSecs?: number | null }[] };

export default function ModelDetailsPage({ params }: Params) {
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(false);
  const modelId = decodeURIComponent(params.modelSlug);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const res = await fetchJson<PricingResp>("/v1/pricing/models", { base: GATEWAY_BASE });
      const g: Record<string, string[]> = {};
      if (res.ok && res.data) {
        for (const m of res.data.models) {
          g[m.modelId] ||= [];
          if (!g[m.modelId].includes(m.region)) g[m.modelId].push(m.region);
        }
      }
      setGroups(g);
      setLoading(false);
    })();
  }, []);

  const regions = useMemo(() => groups[modelId] || [], [groups, modelId]);

  if (!loading && !regions.length) {
    return (
      <main className="min-h-screen bg-neutral-950 text-neutral-100">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h1 className="text-2xl font-semibold">Model not found</h1>
          <p className="mt-2 text-neutral-300">Check the URL or return to the <Link href="/models" className="text-cyan-300 hover:text-cyan-200">catalog</Link>.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="sticky top-0 z-40 backdrop-blur supports-[backdrop-filter]:bg-neutral-950/70 bg-neutral-950/90 border-b border-neutral-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-semibold tracking-tight">GPYou Network</Link>
          <nav className="hidden gap-6 text-sm md:flex">
            <Link href="/playground" className="text-neutral-300 hover:text-white">Playground</Link>
            <Link href="/pricing" className="text-neutral-300 hover:text-white">Pricing</Link>
            <Link href="/docs" className="text-neutral-300 hover:text-white">Docs</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <Breadcrumbs items={[{ href: "/", label: "Home" }, { href: "/models", label: "Models" }, { href: `/models/${encodeURIComponent(modelId)}`, label: modelId }]} />

        <section className="mt-4 grid gap-6 md:grid-cols-3">
          <div className="md:col-span-2">
            <h1 className="text-2xl font-semibold tracking-tight break-all">{modelId}</h1>
            <p className="mt-3 text-neutral-300">Use with our OpenAI-compatible API:</p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed">
              <code>{`curl https://api.gpynet.com/v1/chat/completions \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${modelId}",
    "messages": [
      {"role":"system","content":"You are a concise assistant."},
      {"role":"user","content":"In two bullets, why choose GPYou?"}
    ],
    "stream": true
  }'`}</code>
            </pre>
          </div>

          <aside className="md:col-span-1">
            <div className="rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Regions</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {regions.map((r) => (
                  <span key={r} className="rounded px-2 py-1 text-xs bg-neutral-800 text-neutral-300">{REGIONS[r as keyof typeof REGIONS] || r}</span>
                ))}
              </div>
              <div className="mt-6">
                <Link href={`/playground?model=${encodeURIComponent(modelId)}`} className="inline-flex items-center rounded-xl bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500">Open in Playground</Link>
              </div>
              <div className="mt-6 text-xs text-neutral-400">
                Hugging Face: <a className="text-cyan-300 hover:text-cyan-200" href={`https://huggingface.co/${modelId}`} target="_blank" rel="noreferrer">{modelId}</a>
              </div>
            </div>
          </aside>
        </section>
      </div>
    </main>
  );
}
