// app/(admin)/admin/receipts/page.tsx
"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { verifyReceipt, domain, types, uuidToBytes32Hex, strKeccak32Hex, keccak256Hex } from "@/app/lib/receipt-verify";

type DailyRow = { day: string; requests: number; prompt_tokens: number; output_tokens: number; total_tokens: number; price_usd: number };

function getLS<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function AdminReceiptsPage() {
  const [gateway, setGateway] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [rows, setRows] = useState<DailyRow[] | null>(null);
  const [verifyState, setVerifyState] = useState<{ ok: boolean | null, msg: string }>({ ok: null, msg: "" });

  // Simple client-side verify helper
  const [vSigner, setVSigner] = useState<Address | "">("");
  const [vSignature, setVSignature] = useState<`0x${string}` | "">("");
  const [vKid, setVKid] = useState("1");
  const [vReceiptId, setVReceiptId] = useState("");
  const [vProjectId, setVProjectId] = useState("");
  const [vModelId, setVModelId] = useState("");
  const [vUsage, setVUsage] = useState("0");
  const [vStartedAt, setVStartedAt] = useState("");
  const [vFinishedAt, setVFinishedAt] = useState("");
  const [vBody, setVBody] = useState("{}");

  useEffect(() => {
    setGateway(getLS("admin.gateway", "http://127.0.0.1:8787"));
    setApiKey(getLS("admin.apiKey", ""));
  }, []);

  async function refresh() {
    const r = await fetch(`${gateway}/v1/usage/daily?days=90`, {
      headers: { "content-type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      credentials: "include",
    });
    setRows(await r.json());
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Receipts</h1>
          <p className="mt-2 text-sm text-neutral-400">Daily usage aggregates. Below is a simple EIP-712 verify tool.</p>

          <div className="mt-6 grid grid-cols-1 gap-4 rounded-lg border border-neutral-800 p-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="text-sm font-medium text-neutral-300">Verify Receipt (EIP-712)</div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="col-span-1">Signer
                  <input value={vSigner} onChange={e=>setVSigner(e.target.value as Address)} placeholder="0x..." className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Signature
                  <input value={vSignature} onChange={e=>setVSignature(e.target.value as `0x${string}`)} placeholder="GPY-Signature value (0x...)" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>kid
                  <input value={vKid} onChange={e=>setVKid(e.target.value)} className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Project ID (UUID)
                  <input value={vProjectId} onChange={e=>setVProjectId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Receipt ID (UUID)
                  <input value={vReceiptId} onChange={e=>setVReceiptId(e.target.value)} placeholder="uuid v4/v7" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Model ID
                  <input value={vModelId} onChange={e=>setVModelId(e.target.value)} placeholder="model-id" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Usage (total tokens)
                  <input value={vUsage} onChange={e=>setVUsage(e.target.value)} placeholder="0" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Started At (unix secs)
                  <input value={vStartedAt} onChange={e=>setVStartedAt(e.target.value)} placeholder="unix secs" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
                <label>Finished At (unix secs)
                  <input value={vFinishedAt} onChange={e=>setVFinishedAt(e.target.value)} placeholder="unix secs" className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
                </label>
              </div>
              <label className="text-xs">Response JSON Body
                <textarea value={vBody} onChange={e=>setVBody(e.target.value)} rows={6} className="mt-1 w-full rounded bg-neutral-900 p-2 outline-none" />
              </label>
              <div>
                <button
                  onClick={async () => {
                    try {
                      const bodyBytes = new TextEncoder().encode(vBody);
                      const bodyHash = keccak256Hex(bodyBytes);
                      const msg = {
                        receiptId: uuidToBytes32Hex(vReceiptId),
                        projectId: uuidToBytes32Hex(vProjectId),
                        provider: "0x" + "00".repeat(20) as `0x${string}`,
                        modelHash: strKeccak32Hex(vModelId),
                        usage: BigInt(vUsage || "0"),
                        startedAt: BigInt(vStartedAt || "0"),
                        finishedAt: BigInt(vFinishedAt || "0"),
                        bodyHash,
                        epoch: Math.floor(Number(vFinishedAt || "0") / 604800),
                        kid: Number(vKid || "0"),
                      };
                      const ok = await verifyReceipt({ signer: vSigner as Address, message: msg, signature: vSignature as `0x${string}` });
                      setVerifyState({ ok, msg: ok ? "Signature valid" : "Invalid signature" });
                    } catch (e: any) {
                      setVerifyState({ ok: false, msg: e.message || String(e) });
                    }
                  }}
                  className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10"
                >Verify</button>
                {verifyState.ok !== null && (
                  <span className={"ml-3 text-sm " + (verifyState.ok ? "text-emerald-400" : "text-red-400")}>{verifyState.msg}</span>
                )}
              </div>
            </div>
            <div className="text-xs text-neutral-400">
              <p>How to use:</p>
              <ul className="list-disc pl-5">
                <li>Paste <code>GPY-Signature</code> value (0x...) and <code>GPY-Signer</code> address from the Gateway response headers.</li>
                <li>Fill in Project ID and Receipt ID (UUIDs), and basics (model, usage, timestamps).</li>
                <li>Paste the exact response JSON body to compute <code>bodyHash</code>.</li>
              </ul>
              <p className="mt-2">This verifies the EIP-712 signature client-side.</p>
            </div>
          </div>

          <div className="mt-6">
            <button onClick={refresh} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Refresh</button>
          </div>

          {!!rows && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-800">
              <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>{["Day","Req","Prompt","Output","Total","$ USD"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.day} className="border-t border-neutral-800">
                      <td className="px-3 py-2">{r.day}</td>
                      <td className="px-3 py-2">{r.requests}</td>
                      <td className="px-3 py-2">{r.prompt_tokens}</td>
                      <td className="px-3 py-2">{r.output_tokens}</td>
                      <td className="px-3 py-2">{r.total_tokens}</td>
                      <td className="px-3 py-2">${r.price_usd.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 text-xs text-neutral-400">
            Gateway writes signed receipts after each request; this endpoint gives daily aggregates for dashboarding.
          </div>
        </div>
      </section>
    </main>
  );
}
