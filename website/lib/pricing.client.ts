"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import type { RegionPricing } from "./pricing";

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
    return { minUsdPer1M };
  }, [spec]);

  return { loading: !spec && !error, error, spec, ...helpers };
}
