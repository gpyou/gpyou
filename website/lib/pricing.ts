// website/lib/pricing.ts
// Fetch shared pricing specification from the Gateway API at runtime
// to keep a single source of truth.

import { GATEWAY_BASE } from "@/lib/env";

export interface ModelPricing {
  usd_per_1k_prompt: number;
  usd_per_1k_output: number;
  wu_per_1k_prompt: number;
  wu_per_1k_output: number;
}

interface ModelEntry extends ModelPricing {
  match: string[];
}

interface PricingSpec {
  wu_rate: number;
  models: ModelEntry[];
}

let cachedSpec: PricingSpec | null = null;

async function fetchSpec(): Promise<PricingSpec> {
  if (cachedSpec) return cachedSpec;
  const url = `${GATEWAY_BASE}/v1/pricing`;
  try {
    const res = await fetch(url, { cache: "force-cache", next: { revalidate: 300 } as any });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as PricingSpec | null;
    if (data) {
      cachedSpec = data;
      return data;
    } else {
      cachedSpec = { wu_rate: 0, models: [] };
      return cachedSpec;
    }
  } catch (_e) {
    // Fallback for build/prerender when the gateway isn't reachable.
    const data = (await import("./pricing.fallback.json")) as unknown as PricingSpec;
    cachedSpec = data as unknown as PricingSpec;
    return cachedSpec;
  }
}

export async function forModel(model: string): Promise<ModelPricing> {
  const spec = await fetchSpec();
  const m = model.toLowerCase();
  const entry =
    spec.models.find((me) => me.match.some((p) => m.includes(p))) ||
    spec.models.find((me) => me.match.length === 0) ||
    null;
  if (!entry) {
    return { usd_per_1k_prompt: 0, usd_per_1k_output: 0, wu_per_1k_prompt: 0, wu_per_1k_output: 0 };
  }
  const { usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output } = entry;
  return { usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output };
}

export async function wuRate(): Promise<number> {
  const spec = await fetchSpec();
  return spec.wu_rate;
}

export async function usdPerWu(): Promise<number> {
  const spec = await fetchSpec();
  return spec.wu_rate;
}

// Client hook for convenience in client components
// (kept here to avoid an extra file and keep API discoverable)
export function usePricingClient() {
  // This hook is a no-op on the server.
  // It lazy-loads the spec on the client and exposes helpers.
  if (typeof window === "undefined") {
    return {
      loading: true,
      error: null as Error | null,
      spec: null as unknown as PricingSpec | null,
      forModel: (_m: string) => null as unknown as ModelPricing,
      usdPerWu: () => 0,
    };
  }
  // Dynamically import the client hook implementation to avoid bundling React on the server.
  throw new Error(
    "usePricingClient() can only be used in client components. Add 'use client' and import from '@/lib/pricing.client'."
  );
}
