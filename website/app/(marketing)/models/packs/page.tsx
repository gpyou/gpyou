"use client";

import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { MODELS, PACKS } from "../_data";

export default function PacksRegistryPage() {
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
            { href: "/models/packs", label: "Packs" },
          ]}
        />

        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Model Packs</h1>
        <p className="mt-2 text-neutral-300">
          Content-addressed bundles to pre-warm regional caches and guarantee coverage.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {PACKS.map((p) => (
            <div key={p.id} className="rounded-2xl border border-neutral-900 bg-neutral-900/40 p-5">
              <div className="text-sm text-neutral-400">Pack ID</div>
              <h2 className="text-lg font-semibold text-white tracking-tight">{p.id}</h2>
              <p className="mt-2 text-sm text-neutral-300">{p.blurb}</p>
              <div className="mt-3 text-sm">
                <div className="text-neutral-400">Includes</div>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {p.includes.map((slug) => {
                    const m = MODELS.find((x) => x.slug === slug)!;
                    return (
                      <li key={slug}>
                        <Link href={`/models/${m.slug}`} className="text-cyan-300 hover:text-cyan-200">
                          {m.displayName}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                <div>
                  <div className="text-neutral-400">Est. size</div>
                  <div className="mt-1">{p.estSizeGB} GB</div>
                </div>
                <div>
                  <div className="text-neutral-400">Regions</div>
                  <div className="mt-1">{p.regions.join(", ")}</div>
                </div>
                <div>
                  <div className="text-neutral-400">Version</div>
                  <div className="mt-1">{p.version}</div>
                </div>
              </div>
              <div className="mt-3 text-xs text-neutral-400">Updated {p.updatedAt}</div>

              <div className="mt-5">
                <Link
                  href={`/models/packs/${encodeURIComponent(p.id)}`}
                  className="inline-flex items-center rounded-xl bg-neutral-800 px-3 py-2 text-sm text-neutral-100 hover:bg-neutral-700"
                >
                  View manifest →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
