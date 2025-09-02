// app/legal/dpa/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Data Processing Addendum (DPA) • GPYou Network",
  description:
    "GPYou’s controller–processor terms for customers processing personal data, including SCCs references, security measures, and subprocessors.",
};

const UPDATED = "August 25, 2025";
// Place the signed PDF at /public/legal/dpa/gpyou-dpa-v2025-08.pdf to enable the download link below.

export default function DpaPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          dpa: "Data Processing Addendum",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Data Processing Addendum (DPA)</h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="/legal/dpa/gpyou-dpa-v2025-08.pdf"
              className="rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm hover:border-neutral-600 hover:text-white"
            >
              Download PDF
            </a>
            <Link
              href="/legal/security#subprocessors"
              className="rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm hover:border-neutral-600 hover:text-white"
            >
              View Subprocessors
            </Link>
          </div>

          <nav className="mt-8 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
            <div className="grid gap-2 md:grid-cols-2">
              {[
                ["1. Parties & Scope", "#scope"],
                ["2. Roles & Processing", "#roles"],
                ["3. Customer Instructions", "#instructions"],
                ["4. Confidentiality & Personnel", "#confidentiality"],
                ["5. Security Measures", "#security"],
                ["6. Subprocessors", "#subprocessors"],
                ["7. Data Subject Requests", "#dsr"],
                ["8. Incident Response", "#incidents"],
                ["9. International Transfers & SCCs", "#sccs"],
                ["10. Audits", "#audits"],
                ["11. Return/Deletion", "#deletion"],
                ["12. Liability & Order of Precedence", "#liability"],
                ["Annex I. Details of Processing", "#annex1"],
                ["Annex II. Technical & Organizational Measures", "#annex2"],
                ["Annex III. Subprocessors", "#annex3"],
              ].map(([label, href]) => (
                <Link key={href} href={href} className="text-neutral-300 hover:text-white">
                  {label}
                </Link>
              ))}
            </div>
          </nav>

          <section id="scope" className="prose prose-invert mt-10 max-w-none">
            <h2>1. Parties &amp; Scope</h2>
            <p>
              This DPA forms part of the{" "}
              <Link href="/legal/terms" className="text-[var(--c-verdigris)] hover:underline">
                Terms of Service
              </Link>{" "}
              (the “Agreement”) between the customer entity (“<strong>Customer</strong>”) and GPYou Network (“<strong>Processor</strong>”).
              It governs Processor’s Processing of Personal Data on behalf of Customer in connection with the Services.
            </p>
          </section>

          <section id="roles" className="prose prose-invert mt-8 max-w-none">
            <h2>2. Roles &amp; Processing</h2>
            <p>
              Customer acts as <em>Controller</em>, Processor acts as <em>Processor</em>. Processor will Process Personal Data
              solely to provide the Services and as documented in this DPA, the Agreement, and Customer’s lawful
              instructions.
            </p>
          </section>

          <section id="instructions" className="prose prose-invert mt-8 max-w-none">
            <h2>3. Customer Instructions</h2>
            <p>
              Customer instructs Processor to Process Personal Data to provide, secure, and bill the Services, including
              metering and issuing signed usage receipts. Customer is responsible for the lawfulness of its instructions
              and for notifying Processor of special categories or high-risk processing.
            </p>
          </section>

          <section id="confidentiality" className="prose prose-invert mt-8 max-w-none">
            <h2>4. Confidentiality &amp; Personnel</h2>
            <p>
              Processor ensures personnel with access to Personal Data are bound by confidentiality obligations and
              receive appropriate data protection training and access only what they need.
            </p>
          </section>

          <section id="security" className="prose prose-invert mt-8 max-w-none">
            <h2>5. Security Measures</h2>
            <p>
              Processor implements technical and organizational measures appropriate to the risk, including encryption in
              transit, network isolation, secrets management, and least-privilege access. See Annex II and{" "}
              <Link href="/legal/security" className="text-[var(--c-verdigris)] hover:underline">
                Security
              </Link>
              .
            </p>
          </section>

          <section id="subprocessors" className="prose prose-invert mt-8 max-w-none">
            <h2>6. Subprocessors</h2>
            <p>
              Customer authorizes Processor to engage subprocessors to provide the Services. Processor will impose data
              protection terms no less protective than this DPA and publish a{" "}
              <Link href="/legal/security#subprocessors" className="text-[var(--c-verdigris)] hover:underline">
                Subprocessor List
              </Link>{" "}
              with a mechanism to subscribe to change notifications.
            </p>
          </section>

          <section id="dsr" className="prose prose-invert mt-8 max-w-none">
            <h2>7. Data Subject Requests</h2>
            <p>
              Taking into account the nature of processing, Processor will assist Customer by appropriate technical and
              organizational measures to fulfill data subject requests (access, deletion, etc.) where legally required.
            </p>
          </section>

          <section id="incidents" className="prose prose-invert mt-8 max-w-none">
            <h2>8. Incident Response</h2>
            <p>
              Processor will notify Customer without undue delay upon becoming aware of a Personal Data Breach and will
              provide information available to assist Customer in meeting breach notification obligations.
            </p>
          </section>

          <section id="sccs" className="prose prose-invert mt-8 max-w-none">
            <h2>9. International Transfers &amp; SCCs</h2>
            <p>
              Where Personal Data is transferred internationally, the parties incorporate by reference the applicable
              Standard Contractual Clauses (SCCs) as a transfer mechanism. Annexes I–III of this DPA serve as the SCCs
              Appendices, where applicable.
            </p>
          </section>

          <section id="audits" className="prose prose-invert mt-8 max-w-none">
            <h2>10. Audits</h2>
            <p>
              Upon reasonable written request and subject to confidentiality, Processor will make available information
              necessary to demonstrate compliance and will allow audits by Customer or an independent auditor once per
              year or following a material security incident.
            </p>
          </section>

          <section id="deletion" className="prose prose-invert mt-8 max-w-none">
            <h2>11. Return/Deletion</h2>
            <p>
              Upon termination or at Customer’s written request, Processor will delete or return Personal Data, unless
              retention is required by law or to establish, exercise, or defend legal claims.
            </p>
          </section>

          <section id="liability" className="prose prose-invert mt-8 max-w-none">
            <h2>12. Liability &amp; Order of Precedence</h2>
            <p>
              Each party’s liability under this DPA is subject to the limitations in the Agreement. In case of conflict,
              this DPA prevails over the Agreement with respect to data protection.
            </p>
          </section>

          <section id="annex1" className="prose prose-invert mt-8 max-w-none">
            <h2>Annex I. Details of Processing</h2>
            <ul>
              <li>
                <strong>Subject matter:</strong> provision of OpenAI-compatible API services, metering, and observability.
              </li>
              <li>
                <strong>Duration:</strong> during the term of the Agreement and configured retention windows.
              </li>
              <li>
                <strong>Nature &amp; purpose:</strong> generate model outputs from Customer prompts; issue signed usage receipts.
              </li>
              <li>
                <strong>Types of personal data:</strong> account data, support data, and any personal data included by Customer
                in prompts/outputs (if content logging enabled).
              </li>
              <li>
                <strong>Data subjects:</strong> Customer’s personnel and end users.
              </li>
            </ul>
          </section>

          <section id="annex2" className="prose prose-invert mt-8 max-w-none">
            <h2>Annex II. Technical &amp; Organizational Measures</h2>
            <ul>
              <li>Encryption in transit (TLS), optional at-rest encryption for customer-managed artifacts.</li>
              <li>Network segmentation and isolation of provider nodes; signed usage receipts.</li>
              <li>Access control via least privilege and short-lived credentials; secrets management.</li>
              <li>Secure SDLC, code review, and vulnerability management.</li>
              <li>Incident response runbook and post-incident review.</li>
            </ul>
          </section>

          <section id="annex3" className="prose prose-invert mt-8 max-w-none">
            <h2>Annex III. Subprocessors</h2>
            <p>
              Current subprocessors are listed on the{" "}
              <Link href="/legal/security#subprocessors" className="text-[var(--c-verdigris)] hover:underline">
                Security page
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
            <Link href="/legal/acceptable-use" className="text-neutral-300 hover:text-white">Acceptable Use</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/compliance" className="text-neutral-300 hover:text-white">Compliance</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
