import { parseAbi } from "viem";

export const MERKLE_PAYOUTS_ABI = parseAbi([
  "function epochs(uint64) view returns (bytes32 merkleRoot, string manifestUri, uint64 submittedAt)",
  "function claimed(uint64, address) view returns (bool)",
  "function claim(uint64 epochId, uint256 amount, bytes32[] proof)",
  "function claimTo(uint64 epochId, address to, uint256 amount, bytes32[] proof)",
  "function TOKEN() view returns (address)",
]);

export const ERC20_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

