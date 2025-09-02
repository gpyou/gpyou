"use client";

import { useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function StudioImagePage() {
  const [mode, setMode] = useState<"txt2img" | "img2img">("txt2img");
  const [prompt, setPrompt] = useState("");
  const [strength, setStrength] = useState(0.6);
  const [initImg, setInitImg] = useState<string | null>(null);

  function onUpload(file: File) {
    // TODO: request signed URL → PUT → setInitImg(url)
    setInitImg(URL.createObjectURL(file));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", image: "Image" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Image</h1>
            <Link href="/studio" className="text-sm text-neutral-400 underline">Back to Studio</Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="flex gap-2 text-sm">
                <button onClick={() => setMode("txt2img")} className={tabCls(mode === "txt2img")}>Text→Image</button>
                <button onClick={() => setMode("img2img")} className={tabCls(mode === "img2img")}>Image→Image</button>
              </div>

              <label className="mt-3 block text-sm text-neutral-300">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm" placeholder="Describe what you want…" />

              {mode === "img2img" && (
                <>
                  <div className="mt-3 text-sm text-neutral-300">Reference image</div>
                  <div className="mt-1 rounded-lg border border-dashed border-neutral-700 p-4 text-sm text-neutral-400">
                    <input onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} type="file" accept="image/*" />
                    {initImg && <img alt="" src={initImg} className="mt-3 max-h-48 rounded-lg object-contain" />}
                  </div>
                  <label className="mt-3 block text-sm text-neutral-300">Strength ({strength})</label>
                  <input type="range" min={0} max={1} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} className="mt-1 w-full" />
                </>
              )}

              <div className="mt-3 flex gap-2">
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Generate</button>
                <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Estimate</button>
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950" />
              <p className="mt-2 text-xs text-neutral-500">Estimate via <span className="font-mono">GET /v1/billing/estimate</span>. Stream previews via progress API. </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function tabCls(active: boolean) {
  return [
    "rounded-md px-3 py-1.5",
    active ? "bg-neutral-800 text-white" : "text-neutral-300 hover:bg-neutral-900",
  ].join(" ");
}
