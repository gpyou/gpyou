"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Address, Hex } from "viem";
import { getWalletClient, getTokenMeta } from "@/lib/claims/client";
import { getEpochOnchain, getManifestFromUri, getAccountProof, isClaimed } from "@/lib/claims/fetchers";
import { leafHash, verifyProof } from "@/lib/claims/merkle";
import Link from "next/link";

export default function EpochDetailPage() {
  const params = useParams<{ epochId: string }>();
  const epochId = BigInt(params.epochId);
  const [account, setAccount] = useState<Address | null>(null);
  const [decimals, setDecimals] = useState(18);
  const [symbol, setSymbol] = useState("GPY");
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(()=>{(async()=>{ try{ const wc = await getWalletClient(); if (!wc) return; const [acc] = await wc.requestAccounts(); setAccount(acc);} catch{}})()},[]);
  useEffect(()=>{(async()=>{ try { const meta = await getTokenMeta(); setDecimals(meta.decimals); setSymbol(meta.symbol);} catch{}})()},[]);
  useEffect(()=>{(async()=>{
    try {
      const on = await getEpochOnchain(epochId);
      if (!on) { setErr("Epoch not found"); return; }
      let amountWei: bigint | null = null; let proof: Hex[] = [];
      let manifest: any = null; let claimed: boolean | null = null; let verified = false;
      try {
        manifest = await getManifestFromUri(on.manifestUri);
        if (account) {
          const ap = await getAccountProof(manifest.proofsBaseURI, account);
          if (ap) { amountWei = BigInt(ap.amount); proof = ap.proof as Hex[]; verified = verifyProof(leafHash(account, amountWei), proof, on.merkleRoot); }
          claimed = await isClaimed(epochId, account);
        }
      } catch {}
      setState({ on, manifest, amountWei, proof, claimed, verified });
    } catch(e:any){ setErr(e?.message || String(e)); }
  })()}, [account, epochId]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 text-neutral-100">
      <Link href="/providers/earnings" className="text-sm text-neutral-400 hover:text-neutral-200">← Back to Earnings</Link>
      <h1 className="mt-2 text-xl font-bold">Epoch {String(epochId)}</h1>
      {err && <div className="mt-4 rounded-md border border-red-800 bg-red-950/40 p-3 text-red-200">{err}</div>}
      {state && (
        <div className="mt-4 space-y-3 text-sm">
          <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div>Merkle root</div>
            <div className="font-mono text-xs text-neutral-300 break-all">{state.on.merkleRoot}</div>
          </div>
          <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div>Manifest</div>
            <div className="font-mono text-xs text-neutral-300 break-all">{state.on.manifestUri}</div>
          </div>
          <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div>Your allocation</div>
            <div className="font-mono text-sm">{state.amountWei ? `${(Number(state.amountWei) / 10**decimals).toLocaleString()} ${symbol}` : "No Entry"}</div>
            <div className="text-neutral-400">Proof items: {state.proof?.length || 0} • {state.verified? "Verified" : "Unverified"}</div>
            <div className="text-neutral-400">Claimed: {state.claimed? "Yes" : "No"}</div>
          </div>
        </div>
      )}
    </div>
  );
}

