"use client";
import CTA from "../ui/CTA";
import Row from "../ui/Row";
import { Cpu, Coins, ShieldCheck } from "lucide-react";

export default function ProvidersPane() {
  return (
    <div className="space-y-3">
      <Row
        icon={Cpu}
        title="Run a GPYou Node"
        desc="One‑line Docker install. Advertise LLM and/or Studio capabilities; earn for good service."
        actions={<CTA href="/providers/join">Join</CTA>}
      />
      <Row
        icon={Coins}
        title="Payouts"
        desc="Weekly claims based on signed receipts and quality."
        actions={<CTA href="/docs/providers/payouts">Learn more</CTA>}
      />
      <Row
        icon={ShieldCheck}
        title="Reputation & quality"
        desc="Uptime, cache hits, and fair scheduling. Troubleshooting guides included."
        actions={<CTA href="/docs/providers/reputation-quality">Docs</CTA>}
      />
    </div>
  );
}
