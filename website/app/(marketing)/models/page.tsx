"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { MODELS, REGIONS, type ModelInfo } from "./_data";
import Breadcrumbs from "@/app/components/Breadcrumbs";

function ModelCard({ m }: { m: ModelInfo }) {
  return (
    <div className="group relative rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 shadow-sm hover:border-neutral-700 hover:bg-neutral-900/60 transition">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium text-neutral-300">{m.family}</div>
        {m.isNew && (
          <span className="rounded-full bg-emerald-600/20 px-2 py-0.5 text-xs text-emerald-300">
            New
          </span>
        )}
      </div>
      <h3 className="mt-2 text-lg font-semibold text-white tracking-tight">
        <Link href={`/models/${m.slug}`} className="hover:underline">
          {m.displayName}
        </Link>
      </h3>
      <p className="mt-2 text-sm text-neutral-300">
        {m.description}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {m.paramsLabel ? (
          <span className="rounded-md bg-neutral-800 px-2 py-1 text-xs text-neutral-300">
            {m.paramsLabel}
          </span>
        ) : m.paramsB ? (
          <span className="rounded-md bg-neutral-800 px-2 py-1 text-xs text-neutral-300">
            {m.paramsB}B
          </span>
        ) : null}
        {m.contextTokens && (
          <span className="rounded-md bg-neutral-800 px-2 py-1 text-xs text-neutral-300">
            {Intl.NumberFormat().format(m.contextTokens)} ctx
          </span>
        )}
        <span className="rounded-md bg-neutral-800 px-2 py-1 text-xs text-neutral-300">
          {m.license}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-neutral-300">
        <div>
          <div className="text-neutral-400">Regions</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {m.regions.map((r) => (
              <span
                key={r}
                className={`rounded px-1.5 py-0.5 ${
                  m.cacheWarm.includes(r)
                    ? "bg-amber-600/20 text-amber-300"
                    : "bg-neutral-800 text-neutral-300"
                }`}
                title={m.cacheWarm.includes(r) ? "Warm cache" : "Cold cache"}
              >
                {REGIONS[r]}
              </span>
            ))}
          </div>
        </div>
        <div>
          <div className="text-neutral-400">VRAM (est.)</div>
          <div className="mt-1">{m.suggestedVRAMGB ? `${m.suggestedVRAMGB} GB` : "—"}</div>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between">
        <Link
          href={`/models/${m.slug}`}
          className="text-sm text-cyan-300 hover:text-cyan-200"
        >
          View details →
        </Link>
        <Link
          href={`/playground?model=${encodeURIComponent(m.repo)}`}
          className="text-sm text-emerald-300 hover:text-emerald-200"
        >
          Try in Playground
        </Link>
      </div>
    </div>
  );
}

export default function ModelsCatalogPage() {
  const [q, setQ] = useState("");
  const [family, setFamily] = useState<string>("all");
  const [onlyWarm, setOnlyWarm] = useState<boolean>(false);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return MODELS.filter((m) => {
      if (family !== "all" && m.family !== family) return false;
      if (onlyWarm && m.cacheWarm.length === 0) return false;
      if (!needle) return true;
      return (
        m.displayName.toLowerCase().includes(needle) ||
        m.repo.toLowerCase().includes(needle) ||
        m.tags.some((t) => t.toLowerCase().includes(needle))
      );
    });
  }, [q, family, onlyWarm]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      {/* Header */}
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
        <Breadcrumbs
          items={[
            { href: "/", label: "Home" },
            { href: "/models", label: "Models" },
          ]}
        />
        <section className="mt-4">
          <h1 className="text-2xl font-semibold tracking-tight">Models</h1>
          <p className="mt-2 text-neutral-300">
            Open-source LLMs served over an OpenAI-compatible API. We track popularity, license,
            context window, and regional cache warmness to keep your p95 low.
          </p>

          {/* Controls */}
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search models or tags&hellip;"
              className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-700"
            />
            <select
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-700"
            >
              <option value="all">All families</option>
              <option value="Llama">Llama</option>
              <option value="Qwen">Qwen</option>
              <option value="DeepSeek">DeepSeek</option>
              <option value="Mistral">Mistral</option>
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-neutral-300">
              <input
                type="checkbox"
                checked={onlyWarm}
                onChange={(e) => setOnlyWarm(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-700 bg-neutral-900"
              />
              Show only warm-cached regions
            </label>
          </div>

          {/* Grid */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((m) => (
              <ModelCard key={m.slug} m={m} />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
