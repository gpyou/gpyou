"use client";
import { ARBITRUM_RPC, CHAIN_ID, MERKLE_PAYOUTS_ADDR, IPFS_GATEWAY } from "@/env";
import { MERKLE_PAYOUTS_ABI, ERC20_ABI } from "./abi";
import type { Address, Hex } from "viem";
import { createPublicClient, createWalletClient, http, isAddress, checksumAddress, type PublicClient, custom } from "viem";

export function getPublicClient(): PublicClient {
  return createPublicClient({ chain: undefined, transport: http(ARBITRUM_RPC), key: "gpy-claims" });
}

export async function getWalletClient() {
  if (typeof window === "undefined") return null;
  // @ts-expect-error - injected provider
  const provider = globalThis.ethereum as any | undefined;
  if (!provider) return null;
  const wc = createWalletClient({ transport: custom(provider) });
  return wc.extend((client) => ({
    requestAccounts: async () => {
      const accs = await provider.request({ method: "eth_requestAccounts", params: [] });
      return accs as Address[];
    },
    getChainId: async () => Number(await provider.request({ method: "eth_chainId" })),
    rawProvider: provider,
  }));
}

export function checksummed(addr: string): Address | null {
  return isAddress(addr) ? checksumAddress(addr as Address) : null;
}

export function ipfsToHttp(uri: string): string {
  if (uri.startsWith("ipfs://")) {
    const cid = uri.replace("ipfs://", "");
    return `${IPFS_GATEWAY.replace(/\/$/, "")}/${cid}`;
  }
  return uri;
}

export function getContractAddress(): Address {
  if (!MERKLE_PAYOUTS_ADDR) throw new Error("Missing NEXT_PUBLIC_MERKLE_PAYOUTS_ADDR");
  return MERKLE_PAYOUTS_ADDR;
}

export async function getTokenAddress(client = getPublicClient()): Promise<Address> {
  const addr = await client.readContract({
    abi: MERKLE_PAYOUTS_ABI,
    address: getContractAddress(),
    functionName: "TOKEN",
  });
  return addr as Address;
}

export async function getTokenMeta(client = getPublicClient()): Promise<{ address: Address; decimals: number; symbol: string }>
{
  const token = await getTokenAddress(client);
  const [decimals, symbol] = await Promise.all([
    client.readContract({ abi: ERC20_ABI, address: token, functionName: "decimals" }) as Promise<number>,
    client.readContract({ abi: ERC20_ABI, address: token, functionName: "symbol" }) as Promise<string>,
  ]);
  return { address: token, decimals, symbol };
}
