// app/legal/compliance/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Compliance Disclosures (U.S.) • GPYou Network",
  description:
    "U.S.-compliant posture and disclosures: billing in USD via Stripe credits, token disclosures, KYC/AML, export controls, taxes, and legal requests.",
};

const UPDATED = "August 25, 2025";

export default function CompliancePage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          compliance: "Compliance",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Compliance Disclosures (U.S.)</h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          <section className="prose prose-invert mt-8 max-w-none">
            <h2>1. Billing &amp; Credits (Off-Chain)</h2>
            <p>
              U.S. customers purchase non-transferable <strong>Compute Credits</strong> in USD via Stripe or approved methods.
              Credits fund API usage (per-token metering) and are not a security, stablecoin, or stored value instrument.
            </p>

            <h2>2. GPY Token Disclosures</h2>
            <ul>
              <li>
                <strong>Issuer posture:</strong> The U.S. operating entity does <em>not</em> conduct public sales of GPY.
              </li>
              <li>
                <strong>Work rewards:</strong> Independent providers earn GPY for qualifying work subject to on-chain or program
                rules. Nothing here is an offer to sell or solicitation to buy any token or security.
              </li>
              <li>
                <strong>Valuation:</strong> Provider payouts are computed against metered work and, where applicable, a published
                methodology; signed usage receipts support auditability.
              </li>
            </ul>

            <h2>3. KYC/AML &amp; Sanctions</h2>
            <p>
              We may collect KYC/AML information for enterprise customers and providers where required. We do not permit use
              of the Services by sanctioned persons or jurisdictions and may screen against sanctions lists.
            </p>

            <h2>4. Taxes &amp; Reporting</h2>
            <p>
              We may collect tax information (e.g., W-9/W-8) from U.S. recipients and issue informational returns where
              required. Customers are responsible for their own tax obligations related to use of the Services.
            </p>

            <h2>5. Export Controls</h2>
            <p>
              You are responsible for complying with U.S. and international export laws. The Services may not be used for
              prohibited end uses or by restricted parties.
            </p>

            <h2>6. Legal Process &amp; Law Enforcement</h2>
            <p>
              We respond to valid legal requests consistent with due process and our privacy commitments. Prefer service to{" "}
              <a href="mailto:legal@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                legal@gpynet.com
              </a>
              . Emergency disclosure requests must include sufficient information to assess imminent harm.
            </p>

            <h2>7. HIPAA/PCI/FERPA</h2>
            <p>
              We do not currently offer a HIPAA BAA and the Services are not designed for PHI, PCI card data, or other
              regulated data without your own appropriate controls and agreements.
            </p>

            <h2>8. AI Safety &amp; Transparency</h2>
            <p>
              We support safety evaluations, rate limits, and content filters appropriate to model capability. Customers
              remain responsible for human review and for communicating AI-assisted experiences to their users.
            </p>

            <h2>9. Governance &amp; Changes</h2>
            <p>
              We may update these disclosures as regulations evolve. See{" "}
              <Link href="/legal/terms#compliance" className="text-[var(--c-verdigris)] hover:underline">
                Terms §11
              </Link>{" "}
              and{" "}
              <Link href="/legal/privacy" className="text-[var(--c-verdigris)] hover:underline">
                Privacy
              </Link>
              .
            </p>
          </section>

          <div className="mt-10 flex flex-wrap gap-3 text-sm">
            <Link href="/legal/terms" className="text-neutral-300 hover:text-white">Terms</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/privacy" className="text-neutral-300 hover:text-white">Privacy</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/security" className="text-neutral-300 hover:text-white">Security</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/dpa" className="text-neutral-300 hover:text-white">DPA</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/acceptable-use" className="text-neutral-300 hover:text-white">Acceptable Use</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
