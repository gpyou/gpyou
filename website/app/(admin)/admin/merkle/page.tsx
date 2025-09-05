// app/(admin)/admin/merkle/page.tsx
"use client";

import { useEffect, useState } from "react";

type DailyRow = { day: string; total_tokens: number; price_usd: number };

async function sha256Hex(data: Uint8Array) {
  // Use ArrayBuffer to satisfy DOM BufferSource types
  const digest = await crypto.subtle.digest("SHA-256", data.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

function hexToBytes(hex: string) {
  const out = new Uint8Array(hex.length/2);
  for (let i=0;i<hex.length;i+=2) out[i/2] = parseInt(hex.slice(i,i+2),16);
  return out;
}

async function merkle(leavesHex: string[]) {
  if (!leavesHex.length) return "";
  let level = leavesHex.slice();
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = level[i+1] ?? level[i];
      const h = await sha256Hex(new Uint8Array([...hexToBytes(a), ...hexToBytes(b)]));
      next.push(h);
    }
    level = next;
  }
  return level[0];
}

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function AdminMerklePage() {
  const [gateway, setGateway] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [root, setRoot] = useState<string>("");

  useEffect(() => {
    setGateway(getLS("admin.gateway", "http://127.0.0.1:8787"));
    setApiKey(getLS("admin.apiKey", ""));
  }, []);

  async function load() {
    const r = await fetch(`${gateway}/v1/usage/daily?days=14`, { headers: { ...(apiKey?{Authorization:`Bearer ${apiKey}`}:{}) }, credentials: "include" });
    const j = await r.json();
    setRows(j);
  }

  async function compute() {
    // Synthetic leaves: H(day|total_tokens|price)
    const leaves: string[] = [];
    for (const d of rows) {
      const s = new TextEncoder().encode(`${d.day}|${d.total_tokens}|${d.price_usd.toFixed(6)}`);
      leaves.push(await sha256Hex(s));
    }
    setRoot(await merkle(leaves));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Merkle (demo)</h1>
          <p className="mt-2 text-sm text-neutral-400">Preview a local Merkle root over daily aggregates. Real weekly roots will come from Gateway.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <button onClick={load} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Load usage</button>
            <button onClick={compute} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Compute root</button>
          </div>
          {!!root && <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-sm break-all">Merkle root: <span className="font-mono">{root}</span></div>}
        </div>
      </section>
    </main>
  );
}
