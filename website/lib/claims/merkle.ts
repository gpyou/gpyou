import { Hex, concat, keccak256, padHex } from "viem";

// keccak256(abi.encodePacked(address, uint256))
export function leafHash(account: `0x${string}`, amountWei: bigint): Hex {
  // Packed: 20 bytes of address + 32 bytes uint256
  const addr = padHex(account, { size: 20 });
  const amt = padHex(`0x${amountWei.toString(16)}` as Hex, { size: 32 });
  return keccak256(concat([addr, amt]));
}

// Proof iteration expects ordered pairs: keccak256(left || right)
export function verifyProof(leaf: Hex, proof: Hex[], root: Hex): boolean {
  try {
    let h = leaf;
    for (const p of proof) {
      h = keccak256(concat([h, p]));
    }
    return h.toLowerCase() === root.toLowerCase();
  } catch {
    return false;
  }
}

