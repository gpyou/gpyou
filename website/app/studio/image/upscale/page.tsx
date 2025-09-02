"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function UpscalePage() {
  const [scale, setScale] = useState<2 | 4>(4);
  const [tile, setTile] = useState(true);
  const [img, setImg] = useState<string | null>(null);

  function onUpload(file: File) {
    setImg(URL.createObjectURL(file));
  }

  const estCredits = useMemo(() => (scale === 4 ? 12 : 6) * (tile ? 1.0 : 1.4), [scale, tile]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", image: "Image", upscale: "Upscale" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Upscale</h1>
            <Link href="/studio/image" className="text-sm text-neutral-400 underline">Image tools</Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">Upload an image</div>
              <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} className="mt-2 text-sm" />
              {img && <img alt="" src={img} className="mt-3 max-h-64 rounded-lg object-contain" />}

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <div className="text-sm text-neutral-300">Scale</div>
                  <select value={scale} onChange={(e) => setScale(Number(e.target.value) as 2 | 4)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                    <option value={2}>2×</option>
                    <option value={4}>4×</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-neutral-300">
                  <input type="checkbox" checked={tile} onChange={(e) => setTile(e.target.checked)} /> Tiled (VRAM-safe)
                </label>
                <div className="text-sm text-neutral-400">Est. credits: <span className="font-mono">{estCredits.toFixed(2)}</span></div>
              </div>

              <div className="mt-3 flex gap-2">
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Upscale</button>
              </div>
              <p className="mt-2 text-xs text-neutral-500">Upscale coefficient differs; tiles factor applies.</p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950" />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
