// app/investors/compliance/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Compliance — Investors — GPYou",
  description: "US-compliant posture: customers pay in USD credits; no public issuer sales; provider rewards as work compensation.",
};

export default function InvestorsCompliancePage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ investors: "Investors", compliance: "Compliance" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Compliance overview</h1>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Company stance</h2>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-neutral-300">
                <li>All customer revenue via USD credits (Stripe).</li>
                <li>No public issuer token sales or issuer-seeded DEX liquidity.</li>
                <li>Provider rewards treated as compensation for services.</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Fundraising</h2>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-neutral-300">
                <li>Optional Rule 506(c) private sale to accredited investors with lockups.</li>
                <li>Form D filed after first sale; state notices as required.</li>
              </ul>
            </div>
          </div>

          <p className="mt-6 text-sm text-neutral-500">
            Nothing here is legal or tax advice. Consult counsel for your situation.
          </p>
        </div>
      </section>
    </main>
  );
}
