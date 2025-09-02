// app/legal/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Legal • GPYou Network",
  description:
    "GPYou Network legal hub: Terms, Privacy, DPA, Security, Acceptable Use, and U.S. Compliance disclosures.",
};

const UPDATED = "August 25, 2025";

const cards = [
  {
    href: "/legal/terms",
    title: "Terms of Service",
    blurb:
      "Your agreement with GPYou: accounts, usage rules, billing (USD credits), IP, disclaimers, and liability.",
  },
  {
    href: "/legal/privacy",
    title: "Privacy Notice",
    blurb:
      "Privacy-by-default logging, optional content logging, retention controls, and your data rights.",
  },
  {
    href: "/legal/dpa",
    title: "Data Processing Addendum (DPA)",
    blurb:
      "Controller–processor terms, SCCs references, security measures, and subprocessors. Downloadable PDF.",
    cta: { label: "Download PDF", href: "/legal/dpa/gpyou-dpa-v2025-08.pdf" },
  },
  {
    href: "/legal/security",
    title: "Security",
    blurb:
      "Layered defenses, encryption, access control, incident response, and current subprocessor categories.",
  },
  {
    href: "/legal/acceptable-use",
    title: "Acceptable Use Policy",
    blurb:
      "Prohibited activities, usage restrictions, enforcement, and how to report abuse or vulnerabilities.",
  },
  {
    href: "/legal/compliance",
    title: "Compliance (U.S.)",
    blurb:
      "U.S.-compliant posture: USD credits via Stripe, GPY token disclosures, KYC/AML, taxes, exports, and legal process.",
  },
];

export default function LegalIndexPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs
        baseHref="/legal"
        baseLabel="Legal"
        overrides={{ legal: "Legal" }}
      />

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Legal
          </h1>
          <p className="mt-2 text-sm text-neutral-400">
            Last updated: {UPDATED}
          </p>

          <p className="mt-6 max-w-3xl text-neutral-300">
            This hub collects all GPYou Network policies and disclosures. For
            questions or specific requests (e.g., DPAs, subpoenas, export
            queries), use the contacts below.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <div
                key={card.href}
                className="group rounded-2xl border border-neutral-800 bg-neutral-950/40 p-5 transition hover:border-neutral-700"
              >
                <Link href={card.href} className="block">
                  <h2 className="text-lg font-semibold tracking-tight text-neutral-100 group-hover:text-white">
                    {card.title}
                  </h2>
                </Link>
                <p className="mt-2 text-sm text-neutral-400">{card.blurb}</p>

                <div className="mt-4 flex items-center gap-3">
                  <Link
                    href={card.href}
                    className="text-sm text-[var(--c-verdigris)] underline-offset-4 hover:underline"
                  >
                    View
                  </Link>
                  {card.cta ? (
                    <a
                      href={card.cta.href}
                      className="text-sm text-neutral-300 underline-offset-4 hover:underline"
                    >
                      {card.cta.label}
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-12 rounded-xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-300">
              Contacts
            </h3>
            <div className="mt-3 grid gap-2 text-sm text-neutral-400 sm:grid-cols-2 md:grid-cols-3">
              <div>
                Legal:{" "}
                <a
                  href="mailto:legal@gpynet.com"
                  className="text-[var(--c-verdigris)] hover:underline"
                >
                  legal@gpynet.com
                </a>
              </div>
              <div>
                Privacy:{" "}
                <a
                  href="mailto:privacy@gpynet.com"
                  className="text-[var(--c-verdigris)] hover:underline"
                >
                  privacy@gpynet.com
                </a>
              </div>
              <div>
                Security/Disclosure:{" "}
                <a
                  href="mailto:security@gpynet.com"
                  className="text-[var(--c-verdigris)] hover:underline"
                >
                  security@gpynet.com
                </a>
              </div>
              <div>
                Abuse:{" "}
                <a
                  href="mailto:abuse@gpynet.com"
                  className="text-[var(--c-verdigris)] hover:underline"
                >
                  abuse@gpynet.com
                </a>
              </div>
              <div>
                Subpoenas:{" "}
                <a
                  href="mailto:legal@gpynet.com"
                  className="text-[var(--c-verdigris)] hover:underline"
                >
                  legal@gpynet.com
                </a>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap gap-3 text-sm">
            <Link href="/legal/terms" className="text-neutral-300 hover:text-white">
              Terms
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/privacy" className="text-neutral-300 hover:text-white">
              Privacy
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/dpa" className="text-neutral-300 hover:text-white">
              DPA
            </Link>
            <span className="text-neutral-700">•</span>
            <Link href="/legal/security" className="text-neutral-300 hover:text-white">
              Security
            </Link>
            <span className="text-neutral-700">•</span>
            <Link
              href="/legal/acceptable-use"
              className="text-neutral-300 hover:text-white"
            >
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
