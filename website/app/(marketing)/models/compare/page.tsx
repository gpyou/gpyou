"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { MODELS, REGIONS, type ModelInfo } from "../_data";

export default function CompareModelsPage() {
  const [a, setA] = useState(MODELS[0].slug);
  const [b, setB] = useState(MODELS[1].slug);

  const left = useMemo(() => MODELS.find((m) => m.slug === a)!, [a]);
  const right = useMemo(() => MODELS.find((m) => m.slug === b)!, [b]);

  const Row = ({ k, va, vb }: { k: string; va: React.ReactNode; vb: React.ReactNode }) => (
    <div className="grid grid-cols-3 items-center gap-3 border-b border-neutral-900 py-3 text-sm">
      <div className="text-neutral-400">{k}</div>
      <div className="truncate">{va}</div>
      <div className="truncate">{vb}</div>
    </div>
  );

  const regions = (m: ModelInfo) =>
    m.regions.map((r) => (
      <span
        key={r}
        className={`mr-1 inline-block rounded px-1.5 py-0.5 text-xs ${
          m.cacheWarm.includes(r) ? "bg-amber-600/20 text-amber-300" : "bg-neutral-800 text-neutral-300"
        }`}
      >
        {REGIONS[r]}
      </span>
    ));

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
        <Breadcrumbs
          items={[
            { href: "/", label: "Home" },
            { href: "/models", label: "Models" },
            { href: "/models/compare", label: "Compare" },
          ]}
        />

        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Compare Models</h1>
        <p className="mt-2 text-neutral-300">
          Pick any two models to see specs, context, license, and regional cache warmness side-by-side.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <select
            value={a}
            onChange={(e) => setA(e.target.value)}
            className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-700"
          >
            {MODELS.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.displayName}
              </option>
            ))}
          </select>

          <select
            value={b}
            onChange={(e) => setB(e.target.value)}
            className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-700"
          >
            {MODELS.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-4 rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
          <div />
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
            <div className="text-lg font-semibold">{left.displayName}</div>
            <div className="text-xs text-neutral-400">{left.repo}</div>
          </div>
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
            <div className="text-lg font-semibold">{right.displayName}</div>
            <div className="text-xs text-neutral-400">{right.repo}</div>
          </div>

          <Row
            k="Family"
            va={left.family}
            vb={right.family}
          />
          <Row
            k="License"
            va={left.license}
            vb={right.license}
          />
          <Row
            k="Parameters"
            va={left.paramsLabel ?? (left.paramsB ? `${left.paramsB}B` : "—")}
            vb={right.paramsLabel ?? (right.paramsB ? `${right.paramsB}B` : "—")}
          />
          <Row
            k="Context"
            va={left.contextTokens ? `${Intl.NumberFormat().format(left.contextTokens)} tokens` : "—"}
            vb={right.contextTokens ? `${Intl.NumberFormat().format(right.contextTokens)} tokens` : "—"}
          />
          <Row
            k="VRAM (est.)"
            va={left.suggestedVRAMGB ? `${left.suggestedVRAMGB} GB` : "—"}
            vb={right.suggestedVRAMGB ? `${right.suggestedVRAMGB} GB` : "—"}
          />
          <Row
            k="Regions"
            va={<div className="flex flex-wrap">{regions(left)}</div>}
            vb={<div className="flex flex-wrap">{regions(right)}</div>}
          />
          <Row
            k="Tags"
            va={<div className="flex flex-wrap gap-1">{left.tags.map((t) => <span key={t} className="rounded bg-neutral-800 px-1.5 py-0.5 text-xs">{t}</span>)}</div>}
            vb={<div className="flex flex-wrap gap-1">{right.tags.map((t) => <span key={t} className="rounded bg-neutral-800 px-1.5 py-0.5 text-xs">{t}</span>)}</div>}
          />
        </div>

        <div className="mt-6 rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
          <div className="text-sm text-neutral-300">
            Use either model right now with our OpenAI-compatible API (JS example):
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed">
            <code>{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "https://api.gpynet.com/v1", apiKey: process.env.GPYOU_API_KEY });

const res = await client.chat.completions.create({
  model: "${left.repo}",
  messages: [{ role: "user", content: "Give me two bullet points why GPYou is fast." }],
  stream: false
});`}</code>
          </pre>
        </div>
      </div>
    </main>
  );
}
