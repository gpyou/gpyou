"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function GalleryAssetPage({ params }: { params: { assetId: string } }) {
  const [meta, setMeta] = useState<{ title: string; url: string; author: string; watermarked: boolean } | null>(null);
  useEffect(() => {
    // TODO: GET /v1/gallery/:id
    setMeta({ title: "Cabin", url: "/placeholder.png", author: "@alex", watermarked: true });
  }, [params.assetId]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <Breadcrumbs overrides={{ studio: "Studio", gallery: "Gallery", [params.assetId]: "Asset" }} />
          <h1 className="mt-3 text-2xl font-semibold">{meta?.title ?? "Asset"}</h1>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950" />
              <div className="mt-3 flex items-center gap-2">
                <Link href="/studio" className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Remix in Studio</Link>
                <a href={meta?.url} download className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Download</a>
                <span className={`ml-auto rounded-md px-2 py-1 text-[10px] ${meta?.watermarked ? 'border border-emerald-600/60 text-emerald-400' : 'border border-amber-600/60 text-amber-400'}`}>{meta?.watermarked ? 'watermark: verified' : 'watermark: missing'}</span>
              </div>
              <p className="mt-2 text-xs text-neutral-500">Public assets may be watermarked; Vault copies remain private.</p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">By {meta?.author}</div>
              <div className="mt-2 text-sm text-neutral-400">If the author enabled Remix, this opens with the preset & prompt prefilled.</div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
