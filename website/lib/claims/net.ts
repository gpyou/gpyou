import { CHAIN_ID } from "@/env";

export function chainName(id: number | null | undefined): string {
  switch (Number(id)) {
    case 42161:
      return "Arbitrum One";
    case 421614:
      return "Arbitrum Sepolia";
    default:
      return id ? `Chain ${id}` : "Unknown";
  }
}

export function expectedChainName(): string {
  return chainName(CHAIN_ID);
}

