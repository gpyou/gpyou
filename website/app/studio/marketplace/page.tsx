"use client";

import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function MarketplacePage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", marketplace: "Marketplace" }} />
          <h1 className="mt-3 text-2xl font-semibold">Marketplace (preview)</h1>
          <p className="mt-2 max-w-prose text-sm text-neutral-400">
            Discover presets, fine-tuned LoRAs, and shareable workflows. Week-5 rollout; creators can list items with versioned cards and moderation.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                <div className="aspect-[4/3] w-full rounded-xl border border-neutral-800 bg-neutral-950" />
                <div className="mt-2 text-sm font-medium text-neutral-200">Coming soon</div>
                <div className="text-xs text-neutral-500">Listing cards, versioning, purchase/install flow.</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
