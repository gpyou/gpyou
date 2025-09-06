"use client";

import { useEffect, useMemo, useState } from "react";
import type { ModelPricing } from "./pricing";
import { GATEWAY_BASE } from "@/lib/env";

interface ModelEntry extends ModelPricing {
  match: string[];
}

interface PricingSpec {
  wu_rate: number;
  models: ModelEntry[];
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
        const data = (await res.json()) as PricingSpec | null;
        if (!cancelled) {
          if (data) {
            setSpec(data);
          } else {
            setSpec({ wu_rate: 0, models: [] });
          }
        }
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
    const forModel = (model: string): ModelPricing => {
      if (!spec) return { usd_per_1k_prompt: 0, usd_per_1k_output: 0, wu_per_1k_prompt: 0, wu_per_1k_output: 0 };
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
    };

    const usdPerWu = () => spec?.wu_rate ?? 0;

    return { forModel, usdPerWu };
  }, [spec]);

  return { loading: !spec && !error, error, spec, ...helpers };
}
