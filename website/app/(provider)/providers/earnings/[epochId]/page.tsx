"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Address, Hex } from "viem";
import { getWalletClient, getTokenMeta } from "@/lib/claims/client";
import { getEpochOnchain, getManifestFromUri, getAccountProof, isClaimed } from "@/lib/claims/fetchers";
import { leafHash, verifyProof } from "@/lib/claims/merkle";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { CHAIN_ID } from "@/env";
import { chainName, expectedChainName } from "@/lib/claims/net";
import { explorerAddressUrl, explorerTokenUrl } from "@/lib/claims/explorer";
import { MERKLE_PAYOUTS_ADDR } from "@/env";

export default function EpochDetailPage() {
  const params = useParams<{ epochId: string }>();
  const epochId = BigInt(params.epochId);
  const [account, setAccount] = useState<Address | null>(null);
  const [decimals, setDecimals] = useState(18);
  const [symbol, setSymbol] = useState("GPY");
  const [tokenAddr, setTokenAddr] = useState<`0x${string}` | null>(null);
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);

  useEffect(()=>{(async()=>{ try{ const wc = await getWalletClient(); if (!wc) return; const [acc] = await wc.requestAccounts(); const cid = await wc.getChainId(); setAccount(acc); setChainId(cid);} catch{}})()},[]);
  useEffect(()=>{(async()=>{ try { const meta = await getTokenMeta(); setDecimals(meta.decimals); setSymbol(meta.symbol); setTokenAddr(meta.address as `0x${string}`);} catch{}})()},[]);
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
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs baseHref="/providers" baseLabel="Providers" />
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Link href="/providers/earnings" className="text-sm text-neutral-400 hover:text-neutral-200">← Back to Earnings</Link>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">Epoch {String(epochId)}</h1>
            </div>
            <div className="flex items-center gap-2">
            {MERKLE_PAYOUTS_ADDR && (
              <a
                href={explorerAddressUrl(MERKLE_PAYOUTS_ADDR, CHAIN_ID)}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-block rounded-full border border-neutral-800 bg-neutral-900/40 px-2.5 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
                title="View MerklePayouts on explorer"
              >
                Payouts ↗
              </a>
            )}
            {tokenAddr && (
              <a
                href={explorerTokenUrl(tokenAddr, CHAIN_ID)}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-block rounded-full border border-neutral-800 bg-neutral-900/40 px-2.5 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
                title={`View ${symbol} token on explorer`}
              >
                {symbol} ↗
              </a>
            )}
            <span
              className={[
                "rounded-full border px-2.5 py-1 text-xs",
                account && chainId && chainId !== CHAIN_ID
                  ? "border-red-800 bg-red-900/30 text-red-200"
                  : "border-neutral-800 bg-neutral-900/40 text-neutral-200",
              ].join(" ")}
              title={account && chainId && chainId !== CHAIN_ID ? `Connected: ${chainName(chainId)} • Expected: ${expectedChainName()}` : `Expected: ${expectedChainName()}`}
            >
              {account && chainId
                ? chainId === CHAIN_ID
                  ? `Network: ${expectedChainName()}`
                  : `Wrong network: ${chainName(chainId)}`
                : `Network: ${expectedChainName()}`}
            </span>
            </div>
          </div>
          {err && <div className="mt-4 rounded-2xl border border-red-800 bg-red-900/30 p-3 text-red-200">{err}</div>}
          {state && (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                <div className="text-sm text-neutral-300">Merkle root</div>
                <div className="break-all font-mono text-xs text-neutral-300">{state.on.merkleRoot}</div>
              </div>
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                <div className="text-sm text-neutral-300">Manifest</div>
                <div className="break-all font-mono text-xs text-neutral-300">{state.on.manifestUri}</div>
              </div>
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 md:col-span-2">
                <div className="text-sm text-neutral-300">Your allocation</div>
                <div className="font-mono text-sm">
                  {state.amountWei ? `${(Number(state.amountWei) / 10**decimals).toLocaleString()} ${symbol}` : "No Entry"}
                </div>
                <div className="text-neutral-400">Proof items: {state.proof?.length || 0} • {state.verified? "Verified" : "Unverified"}</div>
                <div className="text-neutral-400">Claimed: {state.claimed? "Yes" : "No"}</div>
              </div>
            </div>
          )}
        </div>
      </section>
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">Local verification must succeed before any claims are allowed.</div>
      </section>
    </main>
  );
}
