"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function StudioVideoPage() {
  const [prompt, setPrompt] = useState("");
  const [w, setW] = useState(768);
  const [h, setH] = useState(432);
  const [frames, setFrames] = useState(48);
  const [fps, setFps] = useState(12);

  const estCredits = useMemo(() => Math.max(6, (w * h / 1_000_000) * frames * 1.6), [w, h, frames]); // 1.6 coeff (svd) 

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", video: "Video" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Short video</h1>
            <Link href="/studio" className="text-sm text-neutral-400 underline">Back to Studio</Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <label className="text-sm text-neutral-300">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm" placeholder="Describe the shot…" />
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <Num label="W" value={w} set={setW} />
                <Num label="H" value={h} set={setH} />
                <Num label="Frames" value={frames} set={setFrames} />
                <Num label="FPS" value={fps} set={setFps} />
              </div>
              <div className="mt-3 text-sm text-neutral-400">Est. credits: <span className="font-mono">{estCredits.toFixed(2)}</span></div>
              <div className="mt-3 flex gap-2">
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Generate</button>
              </div>
              <p className="mt-2 text-xs text-neutral-500">Segments may interleave for fairness; previews stream progressively. </p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-video w-full rounded-xl border border-neutral-800 bg-neutral-950" />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Num({ label, value, set }: { label: string; value: number; set: (n: number) => void }) {
  return (
    <label className="block">
      <div className="text-sm text-neutral-300">{label}</div>
      <input type="number" value={value} onChange={(e) => set(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
    </label>
  );
}
