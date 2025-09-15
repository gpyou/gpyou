"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { getPublicClient, getWalletClient, getTokenMeta, getContractAddress } from "@/lib/claims/client";
import { getAccountProof, getEpochOnchain, getManifestFromUri, isClaimed } from "@/lib/claims/fetchers";
import { leafHash, verifyProof } from "@/lib/claims/merkle";
import ClaimTable from "@/components/providers/ClaimTable";
import type { EpochRow } from "@/lib/claims/types";
import { MERKLE_PAYOUTS_ABI } from "@/lib/claims/abi";

async function fetchEpochsRegistry(): Promise<(string|number)[]> {
  try {
    const res = await fetch("/epochs.json", { cache: "no-store" });
    if (!res.ok) return [];
    return (await res.json()) as (string|number)[];
  } catch { return []; }
}

export default function ProviderEarningsPage() {
  const [account, setAccount] = useState<Address| null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [epochs, setEpochs] = useState<(bigint)[]>([]);
  const [rows, setRows] = useState<EpochRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [decimals, setDecimals] = useState<number>(18);
  const [symbol, setSymbol] = useState<string>("GPY");
  const [manualEpoch, setManualEpoch] = useState<string>("");

  const connect = useCallback(async () => {
    const wc = await getWalletClient();
    if (!wc) { setErr("No wallet found. Please install MetaMask or a compatible wallet."); return; }
    const [acc] = await wc.requestAccounts();
    const cid = await wc.getChainId();
    setAccount(acc);
    setChainId(cid);
  }, []);

  useEffect(()=>{(async ()=>{
    try { const meta = await getTokenMeta(); setDecimals(meta.decimals); setSymbol(meta.symbol);} catch {}
  })()},[]);

  useEffect(()=>{(async ()=>{
    if (!account) return;
    setLoading(true);
    setErr(null);
    try {
      const registry = await fetchEpochsRegistry();
      const ids = registry.map((x)=> BigInt(x as any)).slice(-20); // last N
      setEpochs(ids);
      const client = getPublicClient();
      const out: EpochRow[] = [];
      for (const eid of ids) {
        const on = await getEpochOnchain(eid);
        if (!on) continue; // hide zeros
        let status: EpochRow["status"] = "No Entry";
        let amountWei: bigint | undefined;
        let proof: Hex[] | undefined;
        let claimed: boolean | undefined;
        try {
          const manifest = await getManifestFromUri(on.manifestUri);
          if (manifest.merkleRoot.toLowerCase() !== on.merkleRoot.toLowerCase()) {
            status = "Blocked";
          } else {
            const ap = await getAccountProof(manifest.proofsBaseURI, account);
            if (!ap) { status = "No Entry"; }
            else {
              amountWei = BigInt(ap.amount);
              proof = ap.proof as Hex[];
              const leaf = leafHash(account, amountWei);
              const ok = verifyProof(leaf, proof, on.merkleRoot);
              if (!ok) { status = "Blocked"; }
              else {
                claimed = await isClaimed(eid, account);
                status = claimed ? "Claimed" : "Claimable";
              }
            }
          }
        } catch(e:any) {
          status = "Manifest Unavailable";
        }
        out.push({ epochId: eid, submittedAt: on.submittedAt, manifestUri: on.manifestUri, merkleRoot: on.merkleRoot, amountWei, proof, claimed, status });
      }
      // sort desc by epochId
      out.sort((a,b)=> (a.epochId> b.epochId? -1: 1));
      setRows(out);
    } catch(e:any) { setErr(e?.message || String(e)); }
    finally { setLoading(false);}    
  })()}, [account]);

  const onClaim = useCallback(async (epochId: bigint, amountWei: bigint, proof: Hex[], to?: Address) => {
    const wc = await getWalletClient();
    if (!wc) throw new Error("Wallet not connected");
    const [from] = await wc.requestAccounts();
    const functionName = to && to !== "0x0000000000000000000000000000000000000000" ? "claimTo" : "claim";
    const args = functionName === "claimTo" ? [epochId, to as Address, amountWei, proof] : [epochId, amountWei, proof];
    const hash = await wc.writeContract({
      abi: MERKLE_PAYOUTS_ABI,
      address: getContractAddress(),
      functionName: functionName as any,
      args: args as any,
      account: from,
    });
    return hash;
  }, []);

  const addEpoch = useCallback(async ()=>{
    try {
      const id = manualEpoch.trim();
      if (!id) return;
      const eid = BigInt(id);
      if (epochs.includes(eid)) return;
      setEpochs([eid, ...epochs]);
      setManualEpoch("");
    } catch { setErr("Invalid epoch id"); }
  }, [manualEpoch, epochs]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 text-neutral-100">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Earnings & Claims</h1>
          <div className="mt-1 text-sm text-neutral-400">Claim weekly Merkle distributions safely.</div>
        </div>
        <div>
          {account ? (
            <div className="rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm font-mono">{account}</div>
          ) : (
            <button onClick={connect} className="rounded-md bg-white/90 px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-white">Connect Wallet</button>
          )}
        </div>
      </div>

      {account && (
        <div className="mb-4 flex items-center gap-3">
          <input className="w-48 rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm font-mono outline-none focus:border-neutral-600" placeholder="Add epoch id" value={manualEpoch} onChange={(e)=>setManualEpoch(e.target.value)} />
          <button onClick={addEpoch} className="rounded-md border border-neutral-700 px-3 py-2 text-sm hover:bg-neutral-900">Add Epoch</button>
        </div>
      )}

      {err && <div className="mb-4 rounded-md border border-red-800 bg-red-950/40 p-3 text-red-200">{err}</div>}
      {loading && <div className="rounded-md border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-300">Loading epochs…</div>}

      {account && rows.length > 0 && (
        <ClaimTable rows={rows} account={account} decimals={decimals} tokenSymbol={symbol} onClaim={onClaim} />
      )}

      {!account && (
        <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-6 text-neutral-300">Connect your wallet to see claimable epochs.</div>
      )}
    </div>
  );
}

