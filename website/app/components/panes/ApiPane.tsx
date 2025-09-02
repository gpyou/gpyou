"use client";
import CTA from "../ui/CTA";
import Row from "../ui/Row";
import { Code2, Gauge, ReceiptText } from "lucide-react";

export default function ApiPane() {
  return (
    <div className="space-y-3">
      <Row
        icon={Code2}
        title="OpenAI‑compatible API"
        desc="Switch your base URL and keep your client, tools, and function calling."
        actions={<CTA href="/docs/quickstart">Quickstart</CTA>}
      />
      <Row
        icon={Gauge}
        title="Playground"
        desc="Try models in the browser before integrating."
        actions={<CTA href="/playground">Open playground</CTA>}
      />
      <Row
        icon={ReceiptText}
        title="Usage & receipts"
        desc="Export usage logs and signed receipts (CSV/JSON) for your records."
        actions={<CTA href="/dashboard/projects">Projects</CTA>}
      />
    </div>
  );
}
