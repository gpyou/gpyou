// app/docs/page.tsx
import Link from "next/link";
import { DOCS_SECTIONS, DOCS_UPDATED, API_CALLOUT } from "./_nav";

export default function DocsIndex() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Documentation
          </h1>
          <p className="mt-2 max-w-2xl text-neutral-300">
            Short, practical guides. Use the same OpenAI SDKs and clients—just
            change the base URL and key. Everything else works as expected.
          </p>
          <p className="mt-2 text-sm text-neutral-500">
            Last updated: {DOCS_UPDATED}
          </p>

          {/* Handy callout */}
          <div className="mt-8 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm text-neutral-300">
              <div className="font-medium">API Endpoint &amp; Auth</div>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-neutral-500">
                    Base URL
                  </div>
                  <code className="text-[13px] text-neutral-200">
                    {API_CALLOUT.baseUrl}
                  </code>
                </div>
                <div className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-neutral-500">
                    Auth Header
                  </div>
                  <code className="text-[13px] text-neutral-200">
                    {API_CALLOUT.authHeader}
                  </code>
                </div>
              </div>
              <div className="mt-3 text-xs text-neutral-400">
                {API_CALLOUT.note}{" "}
                <Link
                  href={API_CALLOUT.headersHref}
                  className="text-[var(--c-verdigris)] underline-offset-4 hover:underline"
                >
                  API headers
                </Link>
                .
              </div>
            </div>
          </div>

          {/* Sections (auto-populated) */}
          <div className="mt-10 grid gap-8">
            {DOCS_SECTIONS.map((section) => (
              <Section key={section.id} title={section.title}>
                <CardGrid items={section.items} />
              </Section>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight text-neutral-100">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function CardGrid({
  items,
}: {
  items: { href: string; title: string; desc: string; badge?: string }[];
}) {
  return (
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:border-neutral-700 hover:bg-neutral-900/60"
        >
          <div className="flex items-center justify-between">
            <h3
              className="text-lg font-semibold"
              style={{ color: "var(--c-verdigris)" }}
            >
              {c.title}
            </h3>
            {"badge" in c && c.badge ? (
              <span className="rounded-full border border-neutral-800 bg-neutral-950 px-2 py-1 text-[10px] uppercase tracking-wide text-neutral-300">
                {c.badge}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm text-neutral-300">{c.desc}</p>
        </Link>
      ))}
    </div>
  );
}
