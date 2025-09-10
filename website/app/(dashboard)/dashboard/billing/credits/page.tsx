"use client";

import { useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

const PACKS = [
  { id: "p10", usd: 10 },
  { id: "p25", usd: 25 },
  { id: "p50", usd: 50 },
  { id: "p100", usd: 100 },
];

export default function CreditsPage() {
  const [selected, setSelected] = useState<string>("p25");
  async function buy() {
    try {
      const res = await fetch("/api/billing/credits/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ packId: selected }),
      });
      if (!res.ok) {
        alert("Checkout failed");
        return;
      }
      const { url } = await res.json();
      if (!url) {
        alert("Checkout failed");
        return;
      }
      const sessionId = url.split("/").pop();
      try {
        const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
        if (sessionId && typeof window !== "undefined" && (window as any).Stripe && pk) {
          const stripe = (window as any).Stripe(pk);
          const { error } = await stripe.redirectToCheckout({ sessionId });
          if (!error) return;
        }
      } catch {
        /* ignore */
      }
      window.location.href = url;
    } catch {
      alert("Checkout failed");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", credits: "Credits" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Add credits (Studio)</h1>
          <p className="mt-2 text-sm text-neutral-400">Buy pre-paid credits usable across Studio workflows.</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PACKS.map((p) => (
              <button key={p.id}
                onClick={() => setSelected(p.id)}
                className={[
                  "rounded-2xl border p-5 text-left transition",
                  selected === p.id ? "border-cyan-600 bg-cyan-600/10" : "border-neutral-800 bg-neutral-900/40 hover:border-neutral-700"
                ].join(" ")}
              >
                <div className="text-2xl font-semibold">${p.usd}</div>
                <div className="mt-1 text-sm text-neutral-400">One-time purchase</div>
              </button>
            ))}
          </div>

          <button onClick={buy} className="mt-6 rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
            Continue to checkout
          </button>
        </div>
      </section>
    </main>
  );
}
