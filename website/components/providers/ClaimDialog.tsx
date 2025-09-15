"use client";
import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { formatAmount } from "@/lib/claims/format";

interface Props {
  open: boolean;
  onClose: () => void;
  epochId: bigint;
  amountWei: bigint;
  tokenSymbol: string;
  decimals: number;
  merkleRoot: Hex;
  leaf: Hex;
  proof: Hex[];
  onConfirm: (to?: Address) => Promise<void>;
}

export default function ClaimDialog({ open, onClose, epochId, amountWei, tokenSymbol, decimals, merkleRoot, leaf, proof, onConfirm }: Props) {
  const [to, setTo] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!open) { setTo(""); setBusy(false); setError(null); } }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal>
      <div className="w-full max-w-lg rounded-xl border border-neutral-800 bg-neutral-950 p-6 text-neutral-100 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Confirm Claim</h2>
          <button onClick={onClose} className="rounded px-2 py-1 text-neutral-400 hover:text-neutral-200" aria-label="Close">✕</button>
        </div>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between"><span>Epoch</span><span className="font-mono">{String(epochId)}</span></div>
          <div className="flex justify-between"><span>Amount</span><span className="font-mono">{formatAmount(amountWei, decimals)} {tokenSymbol}</span></div>
          <div className="flex justify-between"><span>Proof length</span><span className="font-mono">{proof.length}</span></div>
          <div className="flex justify-between"><span>Leaf</span><span className="truncate font-mono" title={leaf}>{leaf}</span></div>
          <div className="flex justify-between"><span>Root</span><span className="truncate font-mono" title={merkleRoot}>{merkleRoot}</span></div>
          <div className="pt-2">
            <label className="mb-1 block text-neutral-300">Claim to another address (optional)</label>
            <input className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 font-mono text-sm outline-none focus:border-neutral-500" placeholder="0x..." value={to} onChange={(e)=>setTo(e.target.value)} />
          </div>
          {error && <div className="rounded-md border border-red-800 bg-red-950/40 p-2 text-red-300">{error}</div>}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-md border border-neutral-700 px-4 py-2 text-sm hover:bg-neutral-900">Cancel</button>
          <button disabled={busy} onClick={async ()=>{try {setBusy(true); setError(null); await onConfirm(to as Address);} catch(e:any){ setError(e?.message || String(e)); } finally { setBusy(false);} }} className="rounded-md bg-white/90 px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-white disabled:opacity-60">{busy ? "Claiming..." : "Confirm Claim"}</button>
        </div>
      </div>
    </div>
  );
}

