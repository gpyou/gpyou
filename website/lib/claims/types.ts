import type { Hex, Address } from "viem";

export type EpochId = number | bigint;

export interface EpochOnchain {
  epochId: bigint;
  merkleRoot: Hex; // bytes32
  manifestUri: string;
  submittedAt: number; // seconds
}

export interface EpochManifest {
  epochId: number | string;
  merkleRoot: Hex;
  proofsBaseURI: string; // base URI where proofs/<account>.json are located
  stats?: Record<string, unknown>;
}

export interface AccountProof {
  amount: string; // wei string
  proof: Hex[]; // bytes32[] ordered for left||right hashing
}

export interface EpochRow {
  epochId: bigint;
  submittedAt: number;
  manifestUri: string;
  merkleRoot: Hex;
  amountWei?: bigint; // if has allocation
  proof?: Hex[];
  claimed?: boolean;
  status: "Claimed" | "Claimable" | "No Entry" | "Blocked" | "Manifest Unavailable";
}

