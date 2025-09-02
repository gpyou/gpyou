"use client";
import CTA from "../ui/CTA";
import Row from "../ui/Row";
import { Network, Coins, BarChart3 } from "lucide-react";

export default function InvestorsPane() {
  return (
    <div className="space-y-3">
      <Row
        icon={Network}
        title="Live network health"
        desc="See online nodes, activity, latency and cache warmness across regions."
        actions={<CTA href="/network">Open /network</CTA>}
      />
      <Row
        icon={Coins}
        title="GPY token & on‑chain"
        desc="Read about GPY emissions, staking, and weekly Merkle payouts."
        actions={<CTA href="/docs/onchain/gpy-token">On‑chain docs</CTA>}
      />
      <Row
        icon={BarChart3}
        title="Status & incidents"
        desc="Public status page and SLOs."
        actions={<CTA href="/status">Status</CTA>}
      />
    </div>
  );
}
