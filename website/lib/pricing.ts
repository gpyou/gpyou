import { GATEWAY_BASE } from "@/lib/env";

// New public pricing schema
export interface PublicModelPrice {
  modelId: string;
  region: string;
  per1kTokensCredits: number;
  notes?: string;
}

export interface StudioWURate { op: string; modelId?: string | null; wuCredits: number }

export interface PublicPricing {
  updatedAt: string;
  models: PublicModelPrice[];
  studioWU: StudioWURate[];
}

let cachedPublic: PublicPricing | null = null;

export async function getPublicPricing(): Promise<PublicPricing> {
  if (cachedPublic) return cachedPublic;
  const url = `${GATEWAY_BASE}/v1/pricing`;
  try {
    const res = await fetch(url, { cache: "force-cache", next: { revalidate: 60 } as any });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as PublicPricing;
    cachedPublic = data;
    return data;
  } catch (_e) {
    const fallback: PublicPricing = { updatedAt: new Date().toISOString(), models: [], studioWU: [] };
    cachedPublic = fallback;
    return fallback;
  }
}

export async function creditsPer1k(modelId: string, region?: string): Promise<number> {
  const p = await getPublicPricing();
  const r = region ?? "global";
  const models = Array.isArray((p as any)?.models) ? (p as any).models as PublicModelPrice[] : [];
  const exact = models.find((m) => m.modelId === modelId && m.region === r);
  if (exact) return exact.per1kTokensCredits;
  const fallback = models.find((m) => m.modelId === modelId);
  return fallback?.per1kTokensCredits ?? 0;
}

export async function wuCredits(): Promise<number> {
  const p = await getPublicPricing();
  const studio = Array.isArray((p as any)?.studioWU) ? (p as any).studioWU as StudioWURate[] : [];
  return studio[0]?.wuCredits ?? 0;
}

// Compatibility shims (kept for existing docs)
export interface RegionPricing { min: number; median: number; p90: number }
export interface ModelPricing { usd_per_1k_prompt: number; usd_per_1k_output: number; wu_per_1k_prompt: number; wu_per_1k_output: number }

export async function minUsdPer1M(_region = "global"): Promise<number> {
  // Not supported anymore; return 0 to avoid breakage in tests that still import it.
  return 0;
}

export async function forModel(model: string): Promise<ModelPricing> {
  const cr = await creditsPer1k(model);
  // Convert credits to USD-equivalent of $1/credit for display-only legacy pages
  const usd = cr; // assuming $1/credit in legacy docs
  return { usd_per_1k_prompt: usd, usd_per_1k_output: usd, wu_per_1k_prompt: 0, wu_per_1k_output: 0 };
}

export async function wuRate(): Promise<number> { return 0 }
export async function usdPerWu(): Promise<number> { return 0 }

// Client hook guard
export function usePricingClient() {
  if (typeof window === "undefined") {
    return {
      loading: true,
      error: null as Error | null,
      spec: null as unknown as PublicPricing | null,
      minUsdPer1M: (_r?: string) => 0,
    };
  }
  throw new Error("usePricingClient() can only be used in client components. Add 'use client' and import from '@/lib/pricing.client'.");
}
