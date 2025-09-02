// app/(marketing)/models/_data.ts
// Canonical catalog data for marketing pages (no network calls).
// Keep these tight and truthful; values pulled from official model cards (HF).
// Licenses & specs sourced: Llama 3.1 (license + 128k) • Qwen2.5-14B (Apache-2.0, 131,072 ctx)
// • DeepSeek-V3 (MoE 671B total / 37B active, 128k) • Mistral-Nemo (Apache-2.0, 128k).

export type RegionCode = "us-east" | "us-west" | "eu-west";

export type ModelInfo = {
  slug: string;
  repo: string; // Hugging Face repo id
  displayName: string;
  family: "Llama" | "Qwen" | "DeepSeek" | "Mistral";
  license: string;
  paramsLabel?: string; // e.g., "MoE: 671B total / 37B active"
  paramsB?: number; // keep numeric when meaningful (for sort)
  contextTokens?: number; // max context tokens (when known)
  description: string;
  tasks: Array<"chat" | "code" | "tools" | "multilingual">;
  suggestedVRAMGB?: number; // rough FP16/INT8 blended marketing estimate
  regions: RegionCode[];
  cacheWarm: Array<RegionCode>; // where we plan to keep hot cache
  tags: string[];
  isNew?: boolean;
  packIds?: string[]; // packs this model is part of
};

export const REGIONS: Record<RegionCode, string> = {
  "us-east": "US East",
  "us-west": "US West",
  "eu-west": "EU West",
};

// NOTE: For exact throughput/VRAM per quantization, we’ll show live on /benchmarks,
// but the marketing pages can carry reasonable, conservative estimates.
export const MODELS: ModelInfo[] = [
  {
    slug: "llama-3-1-8b-instruct",
    repo: "meta-llama/Llama-3.1-8B-Instruct",
    displayName: "Llama-3.1 8B Instruct",
    family: "Llama",
    license: "Llama 3.1 Community License",
    paramsB: 8,
    contextTokens: 128_000,
    description:
      "Multilingual chat-tuned 8B model. Strong generalist for apps & tools; great price/perf baseline.",
    tasks: ["chat", "code", "tools", "multilingual"],
    suggestedVRAMGB: 16,
    regions: ["us-east", "us-west", "eu-west"],
    cacheWarm: ["us-east", "eu-west"],
    tags: ["general", "multilingual", "128k"],
    packIds: ["pack://llm-chat-core-v1"],
  },
  {
    slug: "qwen-2-5-14b-instruct",
    repo: "Qwen/Qwen2.5-14B-Instruct",
    displayName: "Qwen2.5-14B Instruct",
    family: "Qwen",
    license: "Apache-2.0",
    paramsB: 14.8,
    contextTokens: 131_072,
    description:
      "Instruct-tuned 14B with long context, strong coding/math. Great multilingual JSON/tooling fidelity.",
    tasks: ["chat", "code", "tools", "multilingual"],
    suggestedVRAMGB: 24,
    regions: ["us-east", "us-west", "eu-west"],
    cacheWarm: ["us-east", "us-west", "eu-west"],
    tags: ["long-context", "apache-2.0", "coding"],
    packIds: ["pack://llm-chat-core-v1"],
  },
  {
    slug: "deepseek-v3",
    repo: "deepseek-ai/DeepSeek-V3",
    displayName: "DeepSeek-V3",
    family: "DeepSeek",
    license: "DeepSeek Model License (commercial-use allowed)",
    paramsLabel: "MoE: 671B total / 37B active",
    contextTokens: 128_000,
    description:
      "Flagship MoE model distilled for reasoning — competitive with frontier closed models in many evals.",
    tasks: ["chat", "code", "tools", "multilingual"],
    suggestedVRAMGB: 80, // MoE distributed — shown here as indicative for cluster/TP
    regions: ["us-east", "eu-west"],
    cacheWarm: ["us-east"],
    tags: ["moe", "reasoning", "128k"],
    packIds: ["pack://reasoning-xl-v1"],
  },
  {
    slug: "deepseek-v3-1",
    repo: "deepseek-ai/DeepSeek-V3.1",
    displayName: "DeepSeek-V3.1 (Hybrid)",
    family: "DeepSeek",
    license: "DeepSeek Model License (commercial-use allowed)",
    paramsLabel: "Hybrid thinking / non-thinking",
    contextTokens: 128_000,
    description:
      "New hybrid mode: toggle chain-of-thought style behavior via chat template; improved tool use & agents.",
    tasks: ["chat", "code", "tools", "multilingual"],
    suggestedVRAMGB: 80,
    regions: ["us-east"],
    cacheWarm: ["us-east"],
    tags: ["hybrid", "agents", "reasoning"],
    isNew: true,
    packIds: ["pack://reasoning-xl-v1"],
  },
  {
    slug: "mistral-nemo-12b-instruct",
    repo: "mistralai/Mistral-Nemo-Instruct-2407",
    displayName: "Mistral-Nemo 12B Instruct",
    family: "Mistral",
    license: "Apache-2.0",
    paramsB: 12.2,
    contextTokens: 128_000,
    description:
      "Compact 12B trained by Mistral + NVIDIA; long context, tool use, and solid multilingual.",
    tasks: ["chat", "code", "tools", "multilingual"],
    suggestedVRAMGB: 20,
    regions: ["us-west", "eu-west"],
    cacheWarm: ["eu-west"],
    tags: ["128k", "apache-2.0", "compact"],
    packIds: ["pack://llm-chat-core-v1"],
  },
];

export const findModel = (slug: string) => MODELS.find((m) => m.slug === slug);

// Packs: content-addressed style ids for cacheable bundles.
// (These are marketing/registry entries; the actual manifests are stored in the Network registry.)
export type Pack = {
  id: string; // e.g., "pack://llm-chat-core-v1"
  title: string;
  blurb: string;
  includes: string[]; // model slugs
  estSizeGB: number; // rough sum of base weights & common tokenizer files
  regions: RegionCode[];
  version: string;
  updatedAt: string;
  notes?: string;
};

export const PACKS: Pack[] = [
  {
    id: "pack://llm-chat-core-v1",
    title: "LLM Chat Core (v1)",
    blurb:
      "A pragmatic trio for most apps: fast generalist, long-context, and multilingual resilience.",
    includes: ["llama-3-1-8b-instruct", "qwen-2-5-14b-instruct", "mistral-nemo-12b-instruct"],
    estSizeGB: 65,
    regions: ["us-east", "us-west", "eu-west"],
    version: "1.0.0",
    updatedAt: "2025-08-25",
    notes: "Common tokenizers deduped; int8/awq variants pre-indexed where licenses allow.",
  },
  {
    id: "pack://reasoning-xl-v1",
    title: "Reasoning XL (v1)",
    blurb:
      "For agents & deep reasoning flows. MoE-centric with hybrid-mode option.",
    includes: ["deepseek-v3", "deepseek-v3-1"],
    estSizeGB: 450, // indicative for partitioned store; actual on-disk varies by sharding scheme
    regions: ["us-east", "eu-west"],
    version: "1.0.0",
    updatedAt: "2025-08-25",
  },
];
