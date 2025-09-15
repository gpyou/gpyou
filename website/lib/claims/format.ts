import { formatUnits, parseUnits } from "viem";

export function formatAmount(wei: bigint, decimals: number, opts?: { maximumFractionDigits?: number }) {
  const s = formatUnits(wei, decimals);
  // Limit to 2–6 fractional digits by default
  const max = opts?.maximumFractionDigits ?? 6;
  const [i, f] = s.split(".");
  if (!f) return i;
  const trimmed = f.replace(/0+$/, "");
  return `${i}.${trimmed.slice(0, Math.max(2, Math.min(max, trimmed.length)))}`;
}

export function toWei(tokenUnits: string, decimals: number): bigint {
  return parseUnits(tokenUnits, decimals);
}

