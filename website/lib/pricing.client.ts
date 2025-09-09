"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import type { RegionPricing, ModelPricing } from "./pricing";

interface PricingSpec {
  regions: Record<string, RegionPricing>;
}

export function usePricingClient() {
  const [spec, setSpec] = useState<PricingSpec | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch(`${GATEWAY_BASE}/v1/pricing`, { cache: "force-cache" });
        if (!res.ok) throw new Error(`Failed to fetch pricing: ${res.status}`);
        const data = (await res.json()) as PricingSpec;
        if (!cancelled) setSpec(data);
      } catch (e: any) {
        if (!cancelled) setError(e);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, []);

  const helpers = useMemo(() => {
    const minUsdPer1M = (region = "global") => {
      const r = spec?.regions[region] ?? (spec ? Object.values(spec.regions)[0] : undefined);
      return r ? r.min * 1000 : 0;
    };
    const forModel = (_model: string): ModelPricing => {
      const usd = minUsdPer1M() / 1000;
      return {
        usd_per_1k_prompt: usd,
        usd_per_1k_output: usd,
        wu_per_1k_prompt: 0,
        wu_per_1k_output: 0,
      };
    };
    const usdPerWu = (): number => {
      // No WU mapping available client-side; keep compatibility shape.
      return 0;
    };
    return { minUsdPer1M, forModel, usdPerWu };
  }, [spec]);

  return { loading: !spec && !error, error, spec, ...helpers };
}
