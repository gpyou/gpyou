export const MERKLE_PAYOUTS_ADDR = process.env.NEXT_PUBLIC_MERKLE_PAYOUTS_ADDR as `0x${string}` | undefined;
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 421614);
export const ARBITRUM_RPC = process.env.NEXT_PUBLIC_ARBITRUM_RPC || "";
export const IPFS_GATEWAY = process.env.NEXT_PUBLIC_IPFS_GATEWAY || "https://ipfs.io/ipfs/";

export function requireEnv() {
  if (!MERKLE_PAYOUTS_ADDR) throw new Error("NEXT_PUBLIC_MERKLE_PAYOUTS_ADDR is not set");
  if (!ARBITRUM_RPC) throw new Error("NEXT_PUBLIC_ARBITRUM_RPC is not set");
}

