// website/lib/pricing.ts
// Load shared pricing specification for build-time usage.

import fs from "fs";
import path from "path";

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

const pricingPath = path.join(__dirname, "..", "..", "pricing", "pricing.json");
const raw = fs.readFileSync(pricingPath, "utf8");
const spec: PricingSpec = JSON.parse(raw);

export function forModel(model: string): ModelPricing {
  const m = model.toLowerCase();
  const entry =
    spec.models.find((me) => me.match.some((p) => m.includes(p))) ||
    spec.models.find((me) => me.match.length === 0)!;
  const { usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output } = entry;
  return { usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output };
}

export function wuRate(): number {
  return spec.wu_rate;
}

export function usdPerWu(): number {
  return spec.wu_rate;
}
