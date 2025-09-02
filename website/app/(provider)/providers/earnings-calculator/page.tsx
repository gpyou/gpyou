import Breadcrumbs from "@/app/components/Breadcrumbs";
import CalculatorClient from "./CalculatorClient";

export default function EarningsCalculatorPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs baseHref="/providers" baseLabel="Providers" />

      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Earnings calculator</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Estimate potential earnings based on output tokens processed. All inputs are editable and for
            illustration only. Replace defaults with your actual throughput and local power costs.
          </p>
          <CalculatorClient />
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">
          <p>
            Once live metrics are available, this page can pre‑fill throughput estimates based on your GPU model and
            model cache configuration.
          </p>
        </div>
      </section>
    </main>
  );
}
