// app/legal/terms/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Terms of Service • GPYou Network",
  description:
    "The Terms of Service for GPYou Network. OpenAI-compatible API, privacy by default, and US-compliant posture.",
};

const UPDATED = "August 25, 2025";

export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Breadcrumbs */}
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{
          legal: "Legal",
          terms: "Terms of Service",
        }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Terms of Service
          </h1>
          <p className="mt-2 text-sm text-neutral-400">Last updated: {UPDATED}</p>

          {/* Intro */}
          <div className="mt-6 space-y-4 text-neutral-300">
            <p>
              Welcome to <strong>GPYou Network</strong> (“<strong>GPYou</strong>,” “we,” “us,” or “our”). These Terms of Service
              (“<strong>Terms</strong>”) govern your access to and use of GPYou’s websites, the OpenAI-compatible API and
              related services (collectively, the “<strong>Services</strong>”). By accessing or using the Services, you agree
              to these Terms. If you are using the Services on behalf of an organization, you represent and warrant
              that you have authority to bind that organization to these Terms.
            </p>
          </div>

          {/* TOC */}
          <nav className="mt-8 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
            <div className="grid gap-2 md:grid-cols-2">
              {[
                ["1. Accounts & Access", "#accounts"],
                ["2. Use of the Services", "#use"],
                ["3. API Keys, Rate Limits & Fair Use", "#api"],
                ["4. Content & Data Handling", "#content"],
                ["5. Fees, Credits & Billing (USD via Stripe)", "#fees"],
                ["6. Acceptable Use Policy", "#aup"],
                ["7. Security & DPA", "#security"],
                ["8. Beta, SLAs & Availability", "#beta"],
                ["9. Open Models & Outputs", "#models"],
                ["10. Providers & GPY Token Disclosures", "#gpy"],
                ["11. Compliance (U.S.)", "#compliance"],
                ["12. Term, Suspension & Termination", "#term"],
                ["13. Confidentiality", "#confidentiality"],
                ["14. Intellectual Property", "#ip"],
                ["15. Disclaimers", "#disclaimers"],
                ["16. Limitation of Liability", "#liability"],
                ["17. Indemnification", "#indemnification"],
                ["18. Governing Law & Venue", "#law"],
                ["19. Changes to These Terms", "#changes"],
                ["20. Contact", "#contact"],
              ].map(([label, href]) => (
                <Link
                  key={href}
                  href={href}
                  className="text-neutral-300 hover:text-white"
                >
                  {label}
                </Link>
              ))}
            </div>
          </nav>

          {/* 1. Accounts */}
          <section id="accounts" className="prose prose-invert mt-10 max-w-none">
            <h2>1. Accounts &amp; Access</h2>
            <p>
              You must create an account to use the Services. You are responsible for safeguarding your account
              credentials and for all activity under your account. You must provide accurate information and keep it
              current. We may require additional verification (e.g., email, billing verification, or organizational proof).
            </p>
          </section>

          {/* 2. Use of Services */}
          <section id="use" className="prose prose-invert mt-8 max-w-none">
            <h2>2. Use of the Services</h2>
            <p>
              Subject to these Terms, GPYou grants you a non-exclusive, non-transferable, revocable license to access and
              use the Services for your internal or product use. You will comply with all applicable laws and our{" "}
              <Link href="/legal/acceptable-use" className="text-[var(--c-verdigris)] hover:underline">
                Acceptable Use Policy
              </Link>
              .
            </p>
          </section>

          {/* 3. API keys */}
          <section id="api" className="prose prose-invert mt-8 max-w-none">
            <h2>3. API Keys, Rate Limits &amp; Fair Use</h2>
            <p>
              API access requires a valid project key. You must keep keys confidential and use them only as permitted.
              We may apply rate limits, quotas, or fair-use rules to protect the network. You will not share keys
              publicly, attempt to bypass limits, or interfere with metering.
            </p>
          </section>

          {/* 4. Content & Data */}
          <section id="content" className="prose prose-invert mt-8 max-w-none">
            <h2>4. Content &amp; Data Handling</h2>
            <ul>
              <li>
                <strong>Your Content.</strong> “Customer Content” means prompts, inputs, files, and outputs you send to or
                receive from the API. You retain ownership of Customer Content.
              </li>
              <li>
                <strong>Privacy by default.</strong> We do <em>not</em> log request/response bodies by default. You may
                optionally enable logging for debugging. We do not use Customer Content to train models unless you
                explicitly opt in.
              </li>
              <li>
                <strong>Usage Receipts.</strong> The system meters usage (e.g., token counts, latency) and issues signed usage
                receipts used for billing and provider payouts. These receipts may contain minimal technical metadata,
                not raw content bodies.
              </li>
              <li>
                <strong>Retention.</strong> Operational logs (non-content) are retained per our{" "}
                <Link href="/legal/privacy" className="text-[var(--c-verdigris)] hover:underline">
                  Privacy Notice
                </Link>
                . You are responsible for your own data retention and backups.
              </li>
            </ul>
          </section>

          {/* 5. Fees */}
          <section id="fees" className="prose prose-invert mt-8 max-w-none">
            <h2>5. Fees, Credits &amp; Billing (USD via Stripe)</h2>
            <p>
              Usage is billed per token using off-chain <strong>Compute Credits</strong> purchased in USD via Stripe or other
              approved methods. Credits are non-transferable and non-refundable except where required by law. Taxes,
              duties, and any applicable withholdings are your responsibility. We may modify pricing with reasonable
              notice; continued use after changes constitutes acceptance.
            </p>
          </section>

          {/* 6. AUP */}
          <section id="aup" className="prose prose-invert mt-8 max-w-none">
            <h2>6. Acceptable Use Policy</h2>
            <p>
              You must comply with our{" "}
              <Link href="/legal/acceptable-use" className="text-[var(--c-verdigris)] hover:underline">
                Acceptable Use Policy
              </Link>
              , which prohibits unlawful content or activity, network abuse, attempts to circumvent safety or usage
              controls, unauthorized model benchmarking disclosures that misrepresent results, and other restricted
              uses.
            </p>
          </section>

          {/* 7. Security & DPA */}
          <section id="security" className="prose prose-invert mt-8 max-w-none">
            <h2>7. Security &amp; DPA</h2>
            <p>
              We implement layered security controls, least-privilege access, and signed usage accounting. Learn more on
              our{" "}
              <Link href="/legal/security" className="text-[var(--c-verdigris)] hover:underline">
                Security page
              </Link>
              . If you are a paying customer that processes personal data, our{" "}
              <Link href="/legal/dpa" className="text-[var(--c-verdigris)] hover:underline">
                Data Processing Addendum (DPA)
              </Link>{" "}
              is available and becomes effective upon countersignature or acceptance via the dashboard.
            </p>
          </section>

          {/* 8. Beta / SLA */}
          <section id="beta" className="prose prose-invert mt-8 max-w-none">
            <h2>8. Beta, SLAs &amp; Availability</h2>
            <p>
              Some features may be labeled alpha, beta, or preview and are provided “as is.” Published SLOs are targets,
              not contractual SLAs, unless expressly stated in an executed order form or enterprise agreement.
            </p>
          </section>

          {/* 9. Models & Outputs */}
          <section id="models" className="prose prose-invert mt-8 max-w-none">
            <h2>9. Open Models &amp; Outputs</h2>
            <p>
              The network serves open-source model families and their variants. You are responsible for evaluating
              suitability, correctness, and legality of outputs for your use case, including implementing human review
              where appropriate. Outputs may be inaccurate or unsafe if misused.
            </p>
          </section>

          {/* 10. GPY / Providers */}
          <section id="gpy" className="prose prose-invert mt-8 max-w-none">
            <h2>10. Providers &amp; GPY Token Disclosures</h2>
            <ul>
              <li>
                <strong>Providers.</strong> Independent node operators (“Providers”) supply GPUs and earn consideration for
                serving metered tokens, subject to quality and uptime rules. Provider participation is governed by
                separate provider terms and/or on-chain program rules.
              </li>
              <li>
                <strong>GPY token.</strong> GPY is a network token used for on-chain incentives and payouts. It is{" "}
                <em>not</em> sold to the public by the U.S. operating entity. Nothing in these Terms constitutes an offer
                to sell or the solicitation of an offer to buy any security or token.
              </li>
            </ul>
          </section>

          {/* 11. Compliance */}
          <section id="compliance" className="prose prose-invert mt-8 max-w-none">
            <h2>11. Compliance (U.S.)</h2>
            <p>
              The U.S. entity bills customers in USD via Stripe for off-chain credits. Where applicable, we collect W-9/W-8
              and tax information from U.S. recipients and maintain FMV logs for tokenized payouts. We do not act as an
              exchanger for others or conduct public token sales in the United States.
              See{" "}
              <Link href="/legal/compliance" className="text-[var(--c-verdigris)] hover:underline">
                Compliance
              </Link>{" "}
              for additional disclosures.
            </p>
          </section>

          {/* 12. Termination */}
          <section id="term" className="prose prose-invert mt-8 max-w-none">
            <h2>12. Term, Suspension &amp; Termination</h2>
            <p>
              These Terms remain in effect until terminated. We may suspend or terminate access immediately for suspected
              violations, security risk, non-payment, or network abuse. You may terminate at any time by closing your
              account. Sections intended to survive (e.g., fees, IP, confidentiality, disclaimers, liability, law) will
              survive termination.
            </p>
          </section>

          {/* 13. Confidentiality */}
          <section id="confidentiality" className="prose prose-invert mt-8 max-w-none">
            <h2>13. Confidentiality</h2>
            <p>
              Non-public information disclosed by one party to the other under these Terms is “Confidential Information.”
              Each party will protect the other’s Confidential Information with reasonable care and use it only to perform
              these Terms. Confidentiality obligations do not apply to information that is public, independently developed,
              or lawfully obtained without restriction.
            </p>
          </section>

          {/* 14. IP */}
          <section id="ip" className="prose prose-invert mt-8 max-w-none">
            <h2>14. Intellectual Property</h2>
            <p>
              GPYou and its licensors retain all right, title, and interest in and to the Services, software, and
              documentation. No rights are granted by implication. You grant GPYou a non-exclusive license to process
              Customer Content solely to provide the Services and maintain security, billing, and compliance.
            </p>
          </section>

          {/* 15. Disclaimers */}
          <section id="disclaimers" className="prose prose-invert mt-8 max-w-none">
            <h2>15. Disclaimers</h2>
            <p>
              THE SERVICES ARE PROVIDED “AS IS” AND “AS AVAILABLE.” TO THE MAXIMUM EXTENT PERMITTED BY LAW, GPYOU
              DISCLAIMS ALL WARRANTIES, WHETHER EXPRESS, IMPLIED, OR STATUTORY, INCLUDING MERCHANTABILITY, FITNESS FOR A
              PARTICULAR PURPOSE, NON-INFRINGEMENT, AND ANY WARRANTIES ARISING OUT OF COURSE OF DEALING OR USAGE.
            </p>
          </section>

          {/* 16. Liability */}
          <section id="liability" className="prose prose-invert mt-8 max-w-none">
            <h2>16. Limitation of Liability</h2>
            <p>
              TO THE MAXIMUM EXTENT PERMITTED BY LAW, GPYOU WILL NOT BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL,
              CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, REVENUE, OR DATA, EVEN IF ADVISED OF
              THE POSSIBILITY. OUR AGGREGATE LIABILITY UNDER THESE TERMS WILL NOT EXCEED THE AMOUNTS PAID BY YOU TO
              GPYOU FOR THE SERVICES IN THE 3 MONTHS BEFORE THE EVENT GIVING RISE TO LIABILITY.
            </p>
          </section>

          {/* 17. Indemnification */}
          <section id="indemnification" className="prose prose-invert mt-8 max-w-none">
            <h2>17. Indemnification</h2>
            <p>
              You will indemnify and hold harmless GPYou and its affiliates, officers, directors, employees, and agents
              from and against any claims, damages, liabilities, costs, and expenses (including reasonable attorneys’
              fees) arising from your use of the Services or violation of these Terms or applicable law.
            </p>
          </section>

          {/* 18. Law & Venue */}
          <section id="law" className="prose prose-invert mt-8 max-w-none">
            <h2>18. Governing Law &amp; Venue</h2>
            <p>
              These Terms are governed by the laws of the State of Wyoming and the United States, without regard to
              conflict-of-laws rules. The parties consent to exclusive jurisdiction and venue in state or federal courts
              located in Wyoming for any dispute not subject to arbitration (if mutually agreed in a separate writing).
            </p>
          </section>

          {/* 19. Changes */}
          <section id="changes" className="prose prose-invert mt-8 max-w-none">
            <h2>19. Changes to These Terms</h2>
            <p>
              We may update these Terms from time to time. Material changes will be posted to this page with an updated
              date. Your continued use of the Services after changes become effective constitutes acceptance.
            </p>
          </section>

          {/* 20. Contact */}
          <section id="contact" className="prose prose-invert mt-8 max-w-none">
            <h2>20. Contact</h2>
            <p>
              Questions about these Terms? Contact us at{" "}
              <a href="mailto:legal@gpynet.com" className="text-[var(--c-verdigris)] hover:underline">
                legal@gpynet.com
              </a>
              .
            </p>
          </section>

          {/* Helpful footer links */}
          <div className="mt-10 flex flex-wrap gap-3 text-sm">
            <Link href="/legal/privacy" className="text-neutral-300 hover:text-white">
              Privacy
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/security" className="text-neutral-300 hover:text-white">
              Security
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/dpa" className="text-neutral-300 hover:text-white">
              DPA
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/acceptable-use" className="text-neutral-300 hover:text-white">
              Acceptable Use
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/compliance" className="text-neutral-300 hover:text-white">
              Compliance
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
