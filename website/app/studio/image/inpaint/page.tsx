"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function InpaintPage() {
  const [img, setImg] = useState<string | null>(null);
  const [mask, setMask] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  function onUpload(file: File) {
    setImg(URL.createObjectURL(file));
  }

  function fakeMask() {
    // TODO: draw on canvas; export PNG as mask
    setMask("/placeholder-mask.png");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", image: "Image", inpaint: "Inpaint" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Inpaint</h1>
            <Link href="/studio/image" className="text-sm text-neutral-400 underline">Image tools</Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">Upload an image</div>
              <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} className="mt-2 text-sm" />
              {img && <img alt="" src={img} className="mt-3 max-h-64 rounded-lg object-contain" />}

              <div className="mt-4 text-sm text-neutral-300">Paint a mask</div>
              <canvas ref={canvasRef} className="mt-2 h-64 w-full rounded-lg border border-neutral-800 bg-neutral-950" />
              <button onClick={fakeMask} className="mt-2 rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Finish mask</button>

              <div className="mt-3">
                <label className="text-sm text-neutral-300">Prompt</label>
                <input className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" placeholder="Describe the fix…" />
              </div>

              <div className="mt-3 flex gap-2">
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Generate</button>
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Estimate</button>
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950" />
              {mask && <p className="mt-2 text-xs text-neutral-500">Mask prepared. Inputs/outputs go via signed URLs.</p>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
