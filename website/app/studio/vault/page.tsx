"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Asset = { id: string; kind: "image" | "video"; title: string; createdAt: string; bytes: number; url: string };

export default function VaultPage() {
  const [quota, setQuota] = useState({ used: 0, limit: 10_000_000_000 }); // bytes
  const [assets, setAssets] = useState<Asset[]>([]);

  useEffect(() => {
    // TODO: GET /v1/vault/assets  & /v1/vault/quota
    setQuota({ used: 1_420_000_000, limit: 10_000_000_000 });
    setAssets([
      { id: "a1", kind: "image", title: "Cabin morning", createdAt: "2025-08-26", bytes: 840_000, url: "/placeholder.png" },
      { id: "a2", kind: "video", title: "City pan", createdAt: "2025-08-25", bytes: 12_300_000, url: "/placeholder.mp4" },
    ]);
  }, []);

  const pct = Math.round((quota.used / quota.limit) * 100);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", vault: "Vault" }} />
          <h1 className="mt-3 text-2xl font-semibold">Vault</h1>
          <p className="mt-2 text-sm text-neutral-400">Private storage; outputs expire unless saved here. Plan-based quotas; optional cold tier. </p>

          <div className="mt-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="text-sm text-neutral-300">Usage</div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
              <div className="h-full bg-neutral-300/40" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 text-xs text-neutral-500">
              {formatBytes(quota.used)} / {formatBytes(quota.limit)} ({pct}%)
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {assets.map((a) => (
              <Link key={a.id} href={`/studio/vault/${a.id}`} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3 hover:border-neutral-700">
                <div className="aspect-[4/3] w-full rounded-xl border border-neutral-800 bg-neutral-950" />
                <div className="mt-2 text-sm font-medium text-neutral-200">{a.title}</div>
                <div className="text-xs text-neutral-500">{new Date(a.createdAt).toLocaleString()} • {formatBytes(a.bytes)}</div>
              </Link>
            ))}
            {!assets.length && <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 text-sm text-neutral-400">No assets yet.</div>}
          </div>
        </div>
      </section>
    </main>
  );
}

function formatBytes(n: number) {
  const u = ["B","KB","MB","GB","TB"]; let i=0; while (n>=1024 && i<u.length-1) { n/=1024; i++; }
  return `${n.toFixed(1)} ${u[i]}`;
}
