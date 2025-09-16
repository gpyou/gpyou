"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Pub = { id: string; title: string; author: string; createdAt: string; url: string; watermarked: boolean };

export default function GalleryPage() {
  const [items, setItems] = useState<Pub[]>([]);
  useEffect(() => {
    // TODO: GET /v1/gallery
    setItems([
      { id: "g1", title: "Cabin", author: "@alex", createdAt: "2025-08-26", url: "/placeholder.png", watermarked: true },
    ]);
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", gallery: "Gallery" }} />
          <h1 className="mt-3 text-2xl font-semibold">Public Gallery</h1>
          <p className="mt-2 text-sm text-neutral-400">Opt-in showcase. Public assets carry invisible watermarks; Remix opens them in Studio. </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((i) => (
              <Link key={i.id} href={`/studio/gallery/${i.id}`} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3 hover:border-neutral-700">
                <div className="aspect-[4/3] w-full rounded-xl border border-neutral-800 bg-neutral-950" />
                <div className="mt-2 flex items-center justify-between text-sm font-medium text-neutral-200">
                  <span>{i.title}</span>
                  <span className={`text-[10px] ${i.watermarked ? 'text-emerald-400' : 'text-amber-400'}`}>{i.watermarked ? 'watermark: verified' : 'watermark: missing'}</span>
                </div>
                <div className="text-xs text-neutral-500">{i.author} • {new Date(i.createdAt).toLocaleString()}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
