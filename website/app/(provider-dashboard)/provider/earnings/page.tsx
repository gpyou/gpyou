// app/(provider-dashboard)/provider/earnings/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import ClaimTable from "@/components/providers/ClaimTable";
import { getPublicClient, getWalletClient, getTokenMeta } from "@/lib/claims/client";
import { getAccountProof, getEpochOnchain, getManifestFromUri, isClaimed } from "@/lib/claims/fetchers";
import { leafHash, verifyProof } from "@/lib/claims/merkle";
import type { EpochRow } from "@/lib/claims/types";

async function fetchEpochsRegistry(): Promise<(string|number)[]> {
  try {
    const res = await fetch("/epochs.json", { cache: "no-store" });
    if (!res.ok) return [];
    return (await res.json()) as (string|number)[];
  } catch { return []; }
}

export default function ProviderEarningsPage() {
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [rows, setRows] = useState<EpochRow[]>([]);
  const [decimals, setDecimals] = useState<number>(18);
  const [symbol, setSymbol] = useState<string>("GPY");
  const [err, setErr] = useState<string | null>(null);

  const connect = useCallback(async () => {
    const wc = await getWalletClient();
    if (!wc) { setErr("No wallet found. Please install MetaMask or a compatible wallet."); return; }
    const [acc] = await wc.requestAccounts();
    const cid = await wc.getChainId();
    setAccount(acc); setChainId(cid);
  }, []);

  useEffect(() => { (async () => { try { const meta = await getTokenMeta(); setDecimals(meta.decimals); setSymbol(meta.symbol); } catch {} })(); }, []);

  useEffect(() => { (async () => {
    if (!account) return;
    setErr(null);
    try {
      const registry = await fetchEpochsRegistry();
      const ids = registry.map((x)=> BigInt(x as any)).slice(-12);
      const out: EpochRow[] = [];
      for (const eid of ids) {
        const on = await getEpochOnchain(eid);
        if (!on) continue;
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
            if (ap) {
              amountWei = BigInt(ap.amount); proof = ap.proof as Hex[];
              const ok = verifyProof(leafHash(account, amountWei), proof, on.merkleRoot);
              if (ok) { claimed = await isClaimed(eid, account); status = claimed ? "Claimed" : "Claimable"; }
              else { status = "Blocked"; }
            }
          }
        } catch {
          status = "Manifest Unavailable";
        }
        out.push({ epochId: eid, submittedAt: on.submittedAt, manifestUri: on.manifestUri, merkleRoot: on.merkleRoot, amountWei, proof, claimed, status });
      }
      out.sort((a,b)=> (a.epochId> b.epochId? -1: 1));
      setRows(out);
    } catch(e:any) { setErr(e?.message || String(e)); }
  })(); }, [account]);

  const onClaim = useCallback(async (epochId: bigint, amountWei: bigint, proof: Hex[], to?: Address) => {
    const wc = await getWalletClient();
    if (!wc) throw new Error("Wallet not connected");
    const [from] = await wc.requestAccounts();
    const functionName = to && to !== "0x0000000000000000000000000000000000000000" ? "claimTo" : "claim";
    const argsClaim = [epochId, amountWei, proof as readonly Hex[]] as const;
    const argsClaimTo = [epochId, to as Address, amountWei, proof as readonly Hex[]] as const;
    const args: readonly [bigint, bigint, readonly Hex[]] | readonly [bigint, Address, bigint, readonly Hex[]] =
      functionName === "claimTo" ? argsClaimTo : argsClaim;
    const client = getPublicClient();
    // Send via injected provider
    const tx = await wc.rawProvider.request({
      method: "eth_sendTransaction",
      params: [{ from, to: (await import("@/lib/claims/client")).getContractAddress(), data: (await import("viem"))
        .encodeFunctionData({ abi: (await import("@/lib/claims/abi")).MERKLE_PAYOUTS_ABI, functionName, args }) }],
    });
    return tx as `0x${string}`;
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", earnings: "Earnings" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Earnings & Claims</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">Connect a wallet to view claimable epochs and submit on-chain claims.</p>

          <div className="mt-4">
            {account ? (
              <div className="rounded-xl border border-neutral-800/70 bg-neutral-900/40 px-3 py-2 text-sm font-mono">{account}</div>
            ) : (
              <button onClick={connect} className="rounded-xl bg-[var(--c-copper)] px-4 py-2 text-sm font-semibold text-black hover:opacity-90">Connect Wallet</button>
            )}
          </div>

          {err && <div className="mt-3 text-sm text-red-400">{err}</div>}

          {account && (
            <div className="mt-6">
              <ClaimTable rows={rows} account={account} decimals={decimals} tokenSymbol={symbol} onClaim={onClaim} chainId={chainId} />
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
