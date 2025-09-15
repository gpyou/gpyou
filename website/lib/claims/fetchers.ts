import type { Address, Hex } from "viem";
import { getPublicClient, getContractAddress, ipfsToHttp, checksummed } from "./client";
import { MERKLE_PAYOUTS_ABI } from "./abi";
import type { EpochManifest, AccountProof, EpochOnchain } from "./types";

export async function getEpochOnchain(epochId: bigint): Promise<EpochOnchain | null> {
  const client = getPublicClient();
  const [merkleRoot, manifestUri, submittedAt] = (await client.readContract({
    abi: MERKLE_PAYOUTS_ABI,
    address: getContractAddress(),
    functionName: "epochs",
    args: [epochId],
  })) as [Hex, string, bigint];
  if (!merkleRoot || merkleRoot === "0x" || /^0x0+$/.test(merkleRoot)) return null;
  return { epochId, merkleRoot, manifestUri, submittedAt: Number(submittedAt) };
}

export async function getManifestFromUri(uri: string): Promise<EpochManifest> {
  const res = await fetch(ipfsToHttp(uri));
  if (!res.ok) throw new Error(`Manifest fetch failed: ${res.status}`);
  return (await res.json()) as EpochManifest;
}

export async function getAccountProof(baseUri: string, account: Address): Promise<AccountProof | null> {
  const cs = checksummed(account);
  if (!cs) return null;
  const url = `${ipfsToHttp(baseUri).replace(/\/$/, "")}/proofs/${cs}.json`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return (await res.json()) as AccountProof;
}

export async function isClaimed(epochId: bigint, account: Address): Promise<boolean> {
  const client = getPublicClient();
  const claimed = await client.readContract({
    abi: MERKLE_PAYOUTS_ABI,
    address: getContractAddress(),
    functionName: "claimed",
    args: [epochId, account],
  });
  return Boolean(claimed);
}

