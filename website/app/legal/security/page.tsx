// app/legal/security/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Security • GPYou Network",
  description:
    "Our security posture: encryption, access control, network isolation, incident response, vulnerability management, and responsible disclosure.",
};

const UPDATED = "August 25, 2025";

export default function SecurityPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          security: "Security",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Security</h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          <nav className="mt-8 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
            <div className="grid gap-2 md:grid-cols-2">
              {[
                ["1. Overview", "#overview"],
                ["2. Data Handling", "#data"],
                ["3. Network & Infrastructure", "#network"],
                ["4. Access Control & Secrets", "#access"],
                ["5. SDLC & Vulnerability Management", "#sdlc"],
                ["6. Incident Response", "#ir"],
                ["7. Subprocessors", "#subprocessors"],
                ["8. Responsible Disclosure", "#rdp"],
              ].map(([label, href]) => (
                <Link key={href} href={href} className="text-neutral-300 hover:text-white">
                  {label}
                </Link>
              ))}
            </div>
          </nav>

          <section id="overview" className="prose prose-invert mt-10 max-w-none">
            <h2>1. Overview</h2>
            <p>
              GPYou applies layered defenses to protect account data and Customer Content. The network issues signed usage
              receipts for metering and payouts while minimizing content collection by default.
            </p>
          </section>

          <section id="data" className="prose prose-invert mt-8 max-w-none">
            <h2>2. Data Handling</h2>
            <ul>
              <li><strong>Privacy by default:</strong> content bodies are not logged unless explicitly enabled.</li>
              <li><strong>Encryption:</strong> TLS in transit; optional encryption for stored artifacts.</li>
              <li><strong>Isolation:</strong> inference workloads are isolated from control plane and billing systems.</li>
              <li><strong>Retention:</strong> configurable retention for optional content logs; operational metadata retained per law.</li>
            </ul>
          </section>

          <section id="network" className="prose prose-invert mt-8 max-w-none">
            <h2>3. Network &amp; Infrastructure</h2>
            <ul>
              <li>Segregated VPCs/VNETs, security groups, and restricted egress.</li>
              <li>Provider nodes authenticate to scheduler; jobs are signed and verified.</li>
              <li>Model cache integrity checks; optional proof-of-inference sampling for quality.</li>
            </ul>
          </section>

          <section id="access" className="prose prose-invert mt-8 max-w-none">
            <h2>4. Access Control &amp; Secrets</h2>
            <ul>
              <li>Least-privilege IAM with short-lived credentials and strong MFA for operators.</li>
              <li>Secrets stored in a dedicated secrets manager; no secrets in code or images.</li>
              <li>Customer API keys are hashed at rest; reveal is not possible after creation.</li>
            </ul>
          </section>

          <section id="sdlc" className="prose prose-invert mt-8 max-w-none">
            <h2>5. SDLC &amp; Vulnerability Management</h2>
            <ul>
              <li>Peer review, CI checks, and dependency scanning; reproducible builds for core components.</li>
              <li>Routine container image updates with CVE tracking and base-image pinning.</li>
              <li>Third-party penetration tests for the control plane prior to GA.</li>
            </ul>
          </section>

          <section id="ir" className="prose prose-invert mt-8 max-w-none">
            <h2>6. Incident Response</h2>
            <ul>
              <li>24×7 on-call rotation during GA; incident severity levels and SLAs defined internally.</li>
              <li>For any Personal Data Breach, customers are notified without undue delay with known details and mitigations.</li>
              <li>Post-incident reviews and corrective actions are tracked to closure.</li>
            </ul>
          </section>

          <section id="subprocessors" className="prose prose-invert mt-8 max-w-none">
            <h2>7. Subprocessors</h2>
            <p className="mb-3">
              We use subprocessors under data protection terms to deliver the Services. Customers can subscribe to change
              notifications. Current categories include:
            </p>
            <ul>
              <li>Cloud infrastructure and CDN</li>
              <li>Payments (Stripe) for USD credits</li>
              <li>Support ticketing and communications</li>
              <li>Observability and log shipping (operational metadata only by default)</li>
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              A live, vendor-specific list will appear here post-vendor finalization.
            </p>
          </section>

          <section id="rdp" className="prose prose-invert mt-8 max-w-none">
            <h2>8. Responsible Disclosure</h2>
            <p>
              If you believe you’ve found a vulnerability, email{" "}
              <a href="mailto:security@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                security@gpynet.com
              </a>
              . Do not publicly disclose before we confirm a fix. We appreciate coordinated disclosure.
            </p>
          </section>

          <div className="mt-10 flex flex-wrap gap-3 text-sm">
            <Link href="/legal/terms" className="text-neutral-300 hover:text-white">Terms</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/privacy" className="text-neutral-300 hover:text-white">Privacy</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/dpa" className="text-neutral-300 hover:text-white">DPA</Link>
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
