"use client";
import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { formatAmount } from "@/lib/claims/format";
import { leafHash, verifyProof } from "@/lib/claims/merkle";
import ClaimDialog from "./ClaimDialog";
import { explorerTxUrl } from "@/lib/claims/explorer";
import { CHAIN_ID } from "@/env";

export interface ClaimRowProps {
  rows: Array<{
    epochId: bigint;
    submittedAt: number;
    manifestUri: string;
    merkleRoot: Hex;
    amountWei?: bigint;
    proof?: Hex[];
    claimed?: boolean;
    status: "Claimed" | "Claimable" | "No Entry" | "Blocked" | "Manifest Unavailable";
  }>;
  account: Address;
  decimals: number;
  tokenSymbol: string;
  onClaim: (epochId: bigint, amountWei: bigint, proof: Hex[], to?: Address) => Promise<`0x${string}`>;
  chainId?: number | null;
}

export default function ClaimTable({ rows, account, decimals, tokenSymbol, onClaim, chainId }: ClaimRowProps) {
  const [dialog, setDialog] = useState<null | { epochId: bigint; amountWei: bigint; proof: Hex[]; root: Hex }>(null);
  const [busyEpoch, setBusyEpoch] = useState<bigint | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null);

  const totalClaimable = useMemo(() => rows.filter(r => r.status === "Claimable" && r.amountWei).reduce((a,b)=> a + (b.amountWei || BigInt(0)), BigInt(0)), [rows]);
  const totalLifetime = useMemo(() => rows.filter(r => r.amountWei).reduce((a,b)=> a + (b.amountWei || BigInt(0)), BigInt(0)), [rows]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4"><div className="text-sm text-neutral-400">Total Lifetime</div><div className="mt-1 text-xl font-semibold">{formatAmount(totalLifetime, decimals)} {tokenSymbol}</div></div>
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4"><div className="text-sm text-neutral-400">Claimable Now</div><div className="mt-1 text-xl font-semibold">{formatAmount(totalClaimable, decimals)} {tokenSymbol}</div></div>
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4"><div className="text-sm text-neutral-400">Connected</div><div className="mt-1 font-mono text-sm">{account}</div></div>
      </div>
      {notice && (
        <div className="rounded-2xl border border-yellow-800 bg-yellow-900/30 p-3 text-yellow-200">
          {notice}
          {txHash ? (
            <>
              {" "}
              <a
                href={explorerTxUrl(txHash, chainId ?? CHAIN_ID)}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4 hover:text-yellow-100"
              >
                View on explorer ↗
              </a>
            </>
          ) : null}
        </div>
      )}
      <div className="overflow-hidden rounded-2xl border border-neutral-800">
        <div className="sticky top-0 grid grid-cols-12 gap-2 border-b border-neutral-800 bg-neutral-900/40 px-3 py-2 text-xs uppercase text-neutral-400">
          <div className="col-span-2">Epoch</div>
          <div className="col-span-3">Submitted (UTC)</div>
          <div className="col-span-3">Amount</div>
          <div className="col-span-2">Status</div>
          <div className="col-span-2 text-right">Actions</div>
        </div>
        <div className="divide-y divide-neutral-900">
          {rows.map((r)=>{
            const canClaim = r.status === "Claimable" && r.amountWei && r.proof && !r.claimed;
            const leaf = r.amountWei ? leafHash(account, r.amountWei) : ("0x" as Hex);
            const verified = r.amountWei && r.proof ? verifyProof(leaf, r.proof, r.merkleRoot) : false;
            return (
              <div key={String(r.epochId)} className="grid grid-cols-12 items-center gap-2 px-3 py-3 text-sm">
                <div className="col-span-2 font-mono">{String(r.epochId)}</div>
                <div className="col-span-3 text-neutral-300">{r.submittedAt ? new Date(r.submittedAt * 1000).toISOString().slice(0,19).replace('T',' ') : "-"}</div>
                <div className="col-span-3 font-mono">{r.amountWei ? `${formatAmount(r.amountWei, decimals)} ${tokenSymbol}` : "-"}</div>
                <div className="col-span-2">
                  <span className={{"Claimed":"text-green-400","Claimable":"text-emerald-400","No Entry":"text-neutral-400","Blocked":"text-red-400","Manifest Unavailable":"text-yellow-400"}[r.status]}>{r.status}{verified?" • verified":""}</span>
                </div>
                <div className="col-span-2 text-right">
                  <button className="mr-2 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-100 hover:bg-neutral-800" onClick={()=> setDialog(r.amountWei && r.proof ? { epochId: r.epochId, amountWei: r.amountWei, proof: r.proof, root: r.merkleRoot } : null)}>View</button>
                  <button disabled={!canClaim || busyEpoch === r.epochId} className="rounded-xl bg-[var(--c-copper)] px-3 py-1.5 text-xs font-semibold text-black hover:opacity-90 disabled:opacity-50" onClick={async ()=>{
                    if (!r.amountWei || !r.proof) return;
                    setBusyEpoch(r.epochId);
                    setNotice(null);
                    try {
                      const tx = await onClaim(r.epochId, r.amountWei, r.proof);
                      setTxHash(tx);
                      setNotice(`Claim sent:`);
                    } catch (e:any) {
                      setNotice(e?.message || String(e));
                      setTxHash(null);
                    } finally { setBusyEpoch(null);} }}>Claim</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {dialog && (
        <ClaimDialog
          open={!!dialog}
          onClose={()=>setDialog(null)}
          epochId={dialog.epochId}
          amountWei={dialog.amountWei}
          tokenSymbol={tokenSymbol}
          decimals={decimals}
          merkleRoot={rows.find(r=>r.epochId===dialog.epochId)!.merkleRoot}
          leaf={leafHash(account, dialog.amountWei)}
          proof={dialog.proof}
          onConfirm={async (to)=>{
            try {
              const tx = await onClaim(dialog.epochId, dialog.amountWei, dialog.proof, to);
              setTxHash(tx);
              setNotice(`Claim sent:`);
              setDialog(null);
            } catch(e:any){
              setNotice(e?.message || String(e));
              setTxHash(null);
            }
          }}
        />
      )}
    </div>
  );
}
