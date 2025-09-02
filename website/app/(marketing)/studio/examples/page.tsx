// app/studio/examples/page.tsx
"use client";

import { useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Example = {
  title: string;
  category: "Photoreal" | "Portrait" | "Product" | "Illustration" | "Anime" | "Video";
  prompt: string;
  preset: string;
};

const EXAMPLES: Example[] = [
  { title: "Modern kitchen scene", category: "Photoreal", preset: "Photoreal Lite", prompt: "ultra wide photo of a modern kitchen with warm under-cabinet lights, marble counters, depth of field, high dynamic range" },
  { title: "Outdoor portrait", category: "Portrait", preset: "Portrait+", prompt: "natural light portrait of a person in a park, golden hour, subtle rim light, 85mm bokeh, skin texture preserved" },
  { title: "Shoes on acrylic", category: "Product", preset: "Product Studio", prompt: "white sneakers on glossy acrylic platform, soft shadow, studio backdrop gradient teal to blue, high detail, catalog ready" },
  { title: "Flat mascot logo", category: "Illustration", preset: "Logo Mark", prompt: "friendly otter mascot, flat vector mark, simple shapes, unmistakable silhouette, minimal color palette" },
  { title: "Anime street", category: "Anime", preset: "Anime Film", prompt: "nighttime rainy street in Tokyo, neon reflections, anime style, soft glow, cinematic angle" },
  { title: "Quick teaser clip", category: "Video", preset: "Short Video (Quick)", prompt: "slow pan across a futuristic city skyline at dusk, moody haze, subtle camera shake, cinematic look" },
];

export default function StudioExamplesPage() {
  const [copied, setCopied] = useState<string | null>(null);

  function copy(txt: string) {
    navigator.clipboard.writeText(txt).then(() => {
      setCopied(txt);
      setTimeout(() => setCopied(null), 1200);
    });
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", examples: "Examples" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Examples</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">Prompts you can copy and run with matching presets.</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {EXAMPLES.map((ex) => (
              <div key={ex.title} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="aspect-[4/3] rounded-xl border border-neutral-800 bg-neutral-950" />
                <div className="mt-3 text-base font-medium text-neutral-200">{ex.title}</div>
                <div className="text-xs text-neutral-400">{ex.category} • {ex.preset}</div>
                <p className="mt-2 line-clamp-4 text-sm text-neutral-300">{ex.prompt}</p>
                <div className="mt-3 flex gap-2">
                  <button onClick={() => copy(ex.prompt)} className="rounded-xl bg-white/10 px-3 py-2 text-sm hover:bg-white/15">
                    {copied === ex.prompt ? "Copied!" : "Copy prompt"}
                  </button>
                  <button className="rounded-xl border border-neutral-700 px-3 py-2 text-sm hover:border-neutral-600">
                    Open in Studio
                  </button>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs text-neutral-500">
            Output thumbnails are placeholders. Rendering connects later.
          </p>
        </div>
      </section>
    </main>
  );
}
