"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import type { PublicPricing } from "./pricing";

export function usePricingClient() {
  const [spec, setSpec] = useState<PublicPricing | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch(`${GATEWAY_BASE}/v1/pricing`, { cache: "force-cache" });
        if (!res.ok) throw new Error(`Failed to fetch pricing: ${res.status}`);
        const data = (await res.json()) as PublicPricing;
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
    const creditsPer1k = (model: string, region = "global") => {
      const m = spec?.models?.find((x) => x.modelId === model && x.region === region)
        ?? spec?.models?.find((x) => x.modelId === model);
      return m?.per1kTokensCredits ?? 0;
    };
    const wuCredits = (): number => spec?.studioWU?.[0]?.wuCredits ?? 0;
    // Back-compat function used by some pages (USD is not available here; return 0 gracefully)
    const usdPerWu = (): number => 0;
    return { creditsPer1k, wuCredits, usdPerWu };
  }, [spec]);

  return { loading: !spec && !error, error, spec, ...helpers };
}
