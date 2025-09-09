import { GATEWAY_BASE } from "@/lib/env";

export interface RegionPricing {
  min: number;
  median: number;
  p90: number;
}

interface PricingSpec {
  regions: Record<string, RegionPricing>;
}

let cachedSpec: PricingSpec | null = null;

async function fetchSpec(): Promise<PricingSpec> {
  if (cachedSpec) return cachedSpec;
  const url = `${GATEWAY_BASE}/v1/pricing`;
  try {
    const res = await fetch(url, { cache: "force-cache", next: { revalidate: 300 } as any });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as PricingSpec;
    cachedSpec = data;
    return data;
  } catch (_e) {
    // Fallback to a safe default when the pricing endpoint is unavailable during build/prerender
    const fallback: PricingSpec = {
      regions: { global: { min: 0, median: 0, p90: 0 } },
    };
    cachedSpec = fallback;
    return fallback;
  }
}

export async function minUsdPer1M(region = "global"): Promise<number> {
  const spec = await fetchSpec();
  const r = spec.regions[region] ?? Object.values(spec.regions)[0];
  return (r?.min ?? 0) * 1000;
}

// Compatibility shims
export interface ModelPricing {
  usd_per_1k_prompt: number;
  usd_per_1k_output: number;
  wu_per_1k_prompt: number;
  wu_per_1k_output: number;
}

export async function forModel(_model: string): Promise<ModelPricing> {
  const usd = (await minUsdPer1M()) / 1000;
  return {
    usd_per_1k_prompt: usd,
    usd_per_1k_output: usd,
    wu_per_1k_prompt: 0,
    wu_per_1k_output: 0,
  };
}

export async function wuRate(): Promise<number> {
  return 0;
}

export async function usdPerWu(): Promise<number> {
  return 0;
}

// Client hook for convenience in client components
export function usePricingClient() {
  if (typeof window === "undefined") {
    return {
      loading: true,
      error: null as Error | null,
      spec: null as unknown as PricingSpec | null,
      minUsdPer1M: (_r?: string) => 0,
    };
  }
  throw new Error(
    "usePricingClient() can only be used in client components. Add 'use client' and import from '@/lib/pricing.client'.",
  );
}
