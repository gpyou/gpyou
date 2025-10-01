// website/lib/regions.ts
// Canonical region labels used across marketing/admin UI

export type RegionCode = "us-east" | "us-west" | "eu-west";

export const REGIONS: Record<RegionCode, string> = {
  "us-east": "US East",
  "us-west": "US West",
  "eu-west": "EU West",
};

