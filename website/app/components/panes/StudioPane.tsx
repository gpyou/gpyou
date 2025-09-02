"use client";
import CTA from "../ui/CTA";
import Row from "../ui/Row";
import { Wand2, CreditCard, ReceiptText } from "lucide-react";

export default function StudioPane() {
  return (
    <div className="space-y-3">
      <Row
        icon={Wand2}
        title="Generate images and short videos"
        desc="Presets for Text→Image, Image→Image, Inpaint, Upscale, and more. No setup required."
        actions={<CTA href="/studio">Open Studio</CTA>}
      />
      <Row
        icon={CreditCard}
        title="Pay with Credits"
        desc="Buy a credit pack or start with sponsored credits. See cost estimates before you run."
        actions={<CTA href="/pricing">View pricing</CTA>}
      />
      <Row
        icon={ReceiptText}
        title="Verifiable receipts"
        desc="Every job emits a signed receipt with model, params, timing, and credits used."
        actions={<CTA href="/dashboard/receipts">Receipts</CTA>}
      />
    </div>
  );
}
