// app/studio/presets/page.tsx
"use client";

import { useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { STUDIO_PRESETS as PRESETS } from "../../studio/_presets";
import { usePricingClient } from "@/lib/pricing.client";

type Workload = "image" | "video";
type Category =
  | "Photoreal"
  | "Portrait"
  | "Product"
  | "Illustration"
  | "Anime"
  | "Logo"
  | "Inpainting"
  | "Upscale"
  | "Video";

const CATEGORIES: Category[] = [
  "Photoreal","Portrait","Product","Illustration","Anime","Logo","Inpainting","Upscale","Video",
];

export default function StudioPresetsPage() {
  const { usdPerWu, loading } = usePricingClient();
  const [activeCategory, setActiveCategory] = useState<Category | "All">("All");
  const [workload, setWorkload] = useState<Workload | "All">("All");
  const filtered = useMemo(() => {
    return PRESETS.filter(p =>
      (activeCategory === "All" || p.category === activeCategory) &&
      (workload === "All" || p.workload === workload)
    );
  }, [activeCategory, workload]);

  const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", presets: "Presets" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Studio Presets</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Browse ready-to-run presets. Estimates use backend <code>wu_estimate</code> and <code>price_usd</code> rates.
          </p>

          <div className="mt-6 flex flex-wrap gap-2">
            <button onClick={() => setActiveCategory("All")} className={`rounded-full px-3 py-1 text-sm border ${activeCategory==="All"?"border-neutral-500 bg-neutral-800":"border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"}`}>All</button>
            {CATEGORIES.map(c => (
              <button key={c} onClick={() => setActiveCategory(c)} className={`rounded-full px-3 py-1 text-sm border ${activeCategory===c?"border-neutral-500 bg-neutral-800":"border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"}`}>{c}</button>
            ))}
            <span className="mx-2 h-6 w-px self-center bg-neutral-800" />
            <button onClick={() => setWorkload("All")} className={`rounded-full px-3 py-1 text-sm border ${workload==="All"?"border-neutral-500 bg-neutral-800":"border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"}`}>All workloads</button>
            <button onClick={() => setWorkload("image")} className={`rounded-full px-3 py-1 text-sm border ${workload==="image"?"border-neutral-500 bg-neutral-800":"border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"}`}>Image</button>
            <button onClick={() => setWorkload("video")} className={`rounded-full px-3 py-1 text-sm border ${workload==="video"?"border-neutral-500 bg-neutral-800":"border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"}`}>Video</button>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map(p => (
              <div key={p.id} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="aspect-[4/3] rounded-xl border border-neutral-800 bg-neutral-950" />
                <div className="mt-3 flex items-center justify-between">
                  <div className="text-base font-medium text-neutral-200">{p.name}</div>
                  <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{p.workload === "image" ? "Image" : "Video"}</span>
                </div>
                <p className="mt-1 text-sm text-neutral-400">{p.desc}</p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div><div className="text-neutral-500">Est. credits</div>{p.estCredits.toFixed(2)}</div>
                  <div><div className="text-neutral-500">Est. time</div>{p.estRuntimeSec}s</div>
                  <div><div className="text-neutral-500">Est. cost</div>{money(p.estCredits)}</div>
                </div>
                <div className="mt-4">
                  <button className="w-full rounded-xl border border-neutral-700 px-3 py-2 text-sm hover:border-neutral-600">
                    Preview preset
                  </button>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs text-neutral-500">Costs reflect {loading ? "…" : usdPerWu().toFixed(4)} USD per work unit.</p>
        </div>
      </section>
    </main>
  );
}
