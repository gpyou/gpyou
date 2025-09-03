import { verifyTypedData, keccak256, type Address } from "viem";

export const domain = { name: "GPYou Receipts", version: "1" } as const;

export const types = {
  GPYReceipt: [
    { name: "receiptId",  type: "bytes32" },
    { name: "projectId",  type: "bytes32" },
    { name: "provider",   type: "bytes20" },
    { name: "modelHash",  type: "bytes32" },
    { name: "usage",      type: "uint256" },
    { name: "startedAt",  type: "uint64"  },
    { name: "finishedAt", type: "uint64"  },
    { name: "bodyHash",   type: "bytes32" },
    { name: "epoch",      type: "uint32"  },
    { name: "kid",        type: "uint16"  }
  ]
} as const;

export function keccak256Hex(input: Uint8Array): `0x${string}` {
  return keccak256(input as any) as `0x${string}`;
}

export function toBytes32Hex(buf: Uint8Array): `0x${string}` {
  if (buf.length === 32) return ("0x" + Buffer.from(buf).toString("hex")) as `0x${string}`;
  const out = new Uint8Array(32); out.set(buf.slice(0, Math.min(32, buf.length)), 0);
  return ("0x" + Buffer.from(out).toString("hex")) as `0x${string}`;
}

export function uuidToBytes32Hex(uuid: string): `0x${string}` {
  const hex = uuid.replaceAll("-", "");
  const out = new Uint8Array(32);
  for (let i=0;i<16;i++) out[i] = parseInt(hex.slice(i*2, i*2+2), 16);
  return ("0x" + Buffer.from(out).toString("hex")) as `0x${string}`;
}

export function strKeccak32Hex(s: string): `0x${string}` {
  return keccak256Hex(new TextEncoder().encode(s));
}

export async function verifyReceipt(opts: {
  signer: Address,
  message: {
    receiptId: `0x${string}`,
    projectId: `0x${string}`,
    provider: `0x${string}`,
    modelHash: `0x${string}`,
    usage: bigint,
    startedAt: number,
    finishedAt: number,
    bodyHash: `0x${string}`,
    epoch: number,
    kid: number,
  },
  signature: `0x${string}`,
}) {
  return verifyTypedData({ address: opts.signer, domain, types, primaryType: "GPYReceipt", message: opts.message, signature: opts.signature });
}
