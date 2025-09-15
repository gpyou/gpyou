import { CHAIN_ID } from "@/env";

export type ChainExplorer = {
  name: string;
  base: string;
  addressUrl: (addr: `0x${string}`) => string;
  txUrl: (hash: `0x${string}`) => string;
  tokenUrl: (addr: `0x${string}`) => string;
};

export function explorerForChain(id?: number | null): ChainExplorer {
  const n = Number(id ?? CHAIN_ID);
  const base = n === 42161 ? "https://arbiscan.io" : n === 421614 ? "https://sepolia.arbiscan.io" : "";
  const name = n === 42161 ? "Arbiscan" : n === 421614 ? "Arbiscan (Sepolia)" : "Explorer";
  return {
    name,
    base,
    addressUrl: (addr) => (base ? `${base}/address/${addr}` : "#"),
    txUrl: (hash) => (base ? `${base}/tx/${hash}` : "#"),
    tokenUrl: (addr) => (base ? `${base}/token/${addr}` : "#"),
  };
}

export function explorerAddressUrl(addr: `0x${string}`, id?: number | null) {
  return explorerForChain(id).addressUrl(addr);
}

export function explorerTxUrl(hash: `0x${string}`, id?: number | null) {
  return explorerForChain(id).txUrl(hash);
}

export function explorerTokenUrl(addr: `0x${string}`, id?: number | null) {
  return explorerForChain(id).tokenUrl(addr);
}

