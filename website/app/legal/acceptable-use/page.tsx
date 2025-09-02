// app/legal/acceptable-use/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Acceptable Use Policy • GPYou Network",
  description:
    "What’s allowed and not allowed on the GPYou Network. Safety, abuse prevention, and prohibited activities.",
};

const UPDATED = "August 25, 2025";

export default function AcceptableUsePage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          "acceptable-use": "Acceptable Use",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Acceptable Use Policy</h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          <section className="prose prose-invert mt-8 max-w-none">
            <h2>1. Overview</h2>
            <p>
              To keep GPYou reliable and safe, all users must comply with this Acceptable Use Policy (AUP) in addition to
              the{" "}
              <Link href="/legal/terms" className="text-[var(--c-verdigris)] hover:underline">
                Terms of Service
              </Link>
              .
            </p>

            <h2>2. Prohibited Activities</h2>
            <ul>
              <li>Illegal content or activity, including content that violates applicable law or court orders.</li>
              <li>Intellectual property infringement or attempts to circumvent IP controls.</li>
              <li>
                Generating or distributing malware, ransomware, or code designed for unauthorized access or harm; brute
                forcing or scanning networks without authorization.
              </li>
              <li>
                Sexual content involving minors; exploitation or endangerment of children; instructions facilitating human
                trafficking or exploitation.
              </li>
              <li>Targeted harassment, threats of violence, or incitement of harm.</li>
              <li>
                Collection or processing of sensitive personal data without a lawful basis and appropriate safeguards.
              </li>
              <li>Disinformation campaigns intended to manipulate civic processes or cause real-world harm.</li>
              <li>Fraud, impersonation, or deceptive practices.</li>
              <li>Attempts to bypass rate limits, quotas, metering, or billing; interference with network integrity.</li>
              <li>
                High-risk use (e.g., medical diagnosis or critical infrastructure) without appropriate human review and
                fail-safes.
              </li>
            </ul>

            <h2>3. Usage Restrictions</h2>
            <ul>
              <li>
                Do not publicly post or share your API keys; do not probe or benchmark the network in ways that violate
                fair-use or misrepresent results.
              </li>
              <li>
                Respect robots.txt and website terms when using models for retrieval or summarization of web content.
              </li>
              <li>
                Comply with export controls and sanctions. You may not use the Services if you are on a restricted party list
                or for prohibited end uses.
              </li>
            </ul>

            <h2>4. Enforcement</h2>
            <p>
              We may suspend or terminate access and report unlawful activity to authorities. Reinstatement may require
              remediation steps and additional controls.
            </p>

            <h2>5. Reporting Abuse</h2>
            <p>
              See{" "}
              <Link href="/legal/security#rdp" className="text-[var(--c-verdigris)] hover:underline">
                Responsible Disclosure
              </Link>{" "}
              or email{" "}
              <a href="mailto:abuse@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                abuse@gpynet.com
              </a>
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
            <Link href="/legal/compliance" className="text-neutral-300 hover:text-white">Compliance</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
