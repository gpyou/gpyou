// app/legal/privacy/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Privacy Notice • GPYou Network",
  description:
    "How GPYou Network handles personal data: privacy-by-default logging, no training on your data unless opted in, retention, rights, and subprocessors.",
};

const UPDATED = "August 25, 2025";

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          privacy: "Privacy",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Privacy Notice</h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          <nav className="mt-8 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
            <div className="grid gap-2 md:grid-cols-2">
              {[
                ["1. Overview & Controller", "#overview"],
                ["2. Data We Collect", "#data"],
                ["3. How We Use Data", "#use"],
                ["4. Logging & Model Training", "#logging"],
                ["5. Retention", "#retention"],
                ["6. Sharing & Subprocessors", "#subprocessors"],
                ["7. Security", "#security"],
                ["8. International Transfers", "#transfers"],
                ["9. Your Rights (GDPR/CPRA)", "#rights"],
                ["10. Children", "#children"],
                ["11. Changes", "#changes"],
                ["12. Contact", "#contact"],
              ].map(([label, href]) => (
                <Link key={href} href={href} className="text-neutral-300 hover:text-white">
                  {label}
                </Link>
              ))}
            </div>
          </nav>

          <section id="overview" className="prose prose-invert mt-10 max-w-none">
            <h2>1. Overview &amp; Controller</h2>
            <p>
              <strong>GPYou Network</strong> (“<strong>GPYou</strong>,” “we,” “us,” or “our”) provides an OpenAI-compatible API
              and related services (“Services”). For personal data processed in connection with your account, GPYou acts as
              a <em>controller</em>. For Customer Content you send to the API on behalf of your end users, you are the
              <em>controller</em> and GPYou acts as your <em>processor</em> under our{" "}
              <Link href="/legal/dpa" className="text-[var(--c-verdigris)] hover:underline">
                Data Processing Addendum (DPA)
              </Link>
              .
            </p>
          </section>

          <section id="data" className="prose prose-invert mt-8 max-w-none">
            <h2>2. Data We Collect</h2>
            <ul>
              <li>
                <strong>Account &amp; Billing:</strong> name, email, authentication data, billing contact, payment status,
                and transactional metadata for USD credits purchased via Stripe.
              </li>
              <li>
                <strong>Operational &amp; Telemetry:</strong> request timestamps, token counts, model/region, latency,
                and signed usage receipts. By default, <em>we do not log request/response bodies</em>.
              </li>
              <li>
                <strong>Customer Content (processor role):</strong> prompts, inputs, and outputs you submit to the API,
                when you explicitly enable content logging for debugging or choose to store artifacts.
              </li>
              <li>
                <strong>Support:</strong> messages you send us, issue details, and attachments.
              </li>
            </ul>
          </section>

          <section id="use" className="prose prose-invert mt-8 max-w-none">
            <h2>3. How We Use Data</h2>
            <ul>
              <li>Provide and meter the Services, including issuing signed usage receipts.</li>
              <li>Process payments in USD credits, prevent fraud/abuse, and enforce rate limits.</li>
              <li>Offer support, improve reliability/observability, and communicate updates.</li>
              <li>Comply with legal obligations (tax documents, sanctions screening, export controls).</li>
            </ul>
          </section>

          <section id="logging" className="prose prose-invert mt-8 max-w-none">
            <h2>4. Logging &amp; Model Training</h2>
            <ul>
              <li>
                <strong>Privacy by default:</strong> content bodies are not logged unless you opt in (per-project) for
                debugging.
              </li>
              <li>
                <strong>No training by default:</strong> we do not use Customer Content to train models unless you
                explicitly opt in.
              </li>
              <li>
                <strong>Configuration:</strong> logging and retention are configurable in your project settings or via
                API headers. See{" "}
                <Link href="/docs/api-reference/headers" className="text-[var(--c-verdigris)] hover:underline">
                  API Headers
                </Link>
                .
              </li>
            </ul>
          </section>

          <section id="retention" className="prose prose-invert mt-8 max-w-none">
            <h2>5. Retention</h2>
            <p>
              We retain account, billing, and operational metadata for as long as needed to provide the Services and meet
              legal requirements. If you enable content logging, you can configure retention windows or delete logs at any
              time via the dashboard or API.
            </p>
          </section>

          <section id="subprocessors" className="prose prose-invert mt-8 max-w-none">
            <h2>6. Sharing &amp; Subprocessors</h2>
            <p>
              We share data with service providers (“subprocessors”) under confidentiality and data protection terms to
              deliver the Services (e.g., cloud infrastructure, payment processing, support tooling). See{" "}
              <Link href="/legal/security#subprocessors" className="text-[var(--c-verdigris)] hover:underline">
                Security &amp; Subprocessors
              </Link>
              .
            </p>
          </section>

          <section id="security" className="prose prose-invert mt-8 max-w-none">
            <h2>7. Security</h2>
            <p>
              We apply layered controls, least-privilege access, and signed metering. Details are on our{" "}
              <Link href="/legal/security" className="text-[var(--c-verdigris)] hover:underline">
                Security page
              </Link>
              .
            </p>
          </section>

          <section id="transfers" className="prose prose-invert mt-8 max-w-none">
            <h2>8. International Transfers</h2>
            <p>
              Data may be processed in the United States or other regions where we or our subprocessors operate. For EU/UK
              personal data, we rely on appropriate safeguards (e.g., SCCs) via our{" "}
              <Link href="/legal/dpa" className="text-[var(--c-verdigris)] hover:underline">
                DPA
              </Link>
              .
            </p>
          </section>

          <section id="rights" className="prose prose-invert mt-8 max-w-none">
            <h2>9. Your Rights (GDPR/CPRA)</h2>
            <p>
              Subject to law, you may request access, correction, deletion, portability, or restriction of your personal
              data. If we process your data as a processor for your organization, contact your controller first. You can
              reach us at{" "}
              <a href="mailto:privacy@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                privacy@gpynet.com
              </a>
              .
            </p>
          </section>

          <section id="children" className="prose prose-invert mt-8 max-w-none">
            <h2>10. Children</h2>
            <p>The Services are not directed to children under 13, and we do not knowingly collect their data.</p>
          </section>

          <section id="changes" className="prose prose-invert mt-8 max-w-none">
            <h2>11. Changes</h2>
            <p>We will post updates to this page and revise the “Last updated” date above.</p>
          </section>

          <section id="contact" className="prose prose-invert mt-8 max-w-none">
            <h2>12. Contact</h2>
            <p>
              Questions about this Privacy Notice? Contact{" "}
              <a href="mailto:privacy@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                privacy@gpynet.com
              </a>
              .
            </p>
          </section>

          <div className="mt-10 flex flex-wrap gap-3 text-sm">
            <Link href="/legal/terms" className="text-neutral-300 hover:text-white">Terms</Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/security" className="text-neutral-300 hover:text-white">Security</Link>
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
