"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Receipt = {
  job_id: string;
  credits: number;
  model: string;
  width: number;
  height: number;
  steps?: number;
  frames?: number;
  started_at: string;
  ended_at: string;
};

export default function VaultAssetDetail({ params }: { params: { assetId: string } }) {
  const [meta, setMeta] = useState<{ title: string; url: string; kind: "image" | "video" } | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    // TODO: GET /v1/vault/assets/:id  and /v1/receipts/:job_id
    setMeta({ title: "Cabin morning", url: "/placeholder.png", kind: "image" });
    setReceipt({
      job_id: "018f…",
      credits: 31.46,
      model: "sdxl-1.0",
      width: 1024,
      height: 1024,
      steps: 30,
      started_at: "2025-08-27T02:14:03Z",
      ended_at: "2025-08-27T02:14:10Z",
    });
  }, [params.assetId]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <Breadcrumbs overrides={{ studio: "Studio", vault: "Vault", [params.assetId]: "Asset" }} />
          <h1 className="mt-3 text-2xl font-semibold">{meta?.title ?? "Asset"}</h1>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950" />
              <div className="mt-3 flex gap-2">
                <a href={meta?.url} download className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Download</a>
                <Link href="/studio" className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Remix in Studio</Link>
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
              <div className="text-neutral-300">Receipt</div>
              {receipt ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                  <Item k="Job ID" v={receipt.job_id} />
                  <Item k="Credits" v={receipt.credits.toFixed(2)} />
                  <Item k="Model" v={receipt.model} />
                  <Item k="Size" v={`${receipt.width}×${receipt.height}`} />
                  {receipt.steps ? <Item k="Steps" v={String(receipt.steps)} /> : null}
                  {receipt.frames ? <Item k="Frames" v={String(receipt.frames)} /> : null}
                  <Item k="Started" v={new Date(receipt.started_at).toLocaleString()} />
                  <Item k="Ended" v={new Date(receipt.ended_at).toLocaleString()} />
                </dl>
              ) : (
                <div className="mt-2 text-neutral-500">Loading…</div>
              )}
              <p className="mt-3 text-xs text-neutral-500">Receipts are HMAC-signed, include hashes and pricing, and back provider payouts.</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt className="text-neutral-500">{k}</dt>
      <dd className="font-mono text-neutral-200">{v}</dd>
    </>
  );
}
