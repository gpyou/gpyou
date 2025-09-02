// app/docs/security/page.tsx
import Link from "next/link";

const UPDATED = "August 26, 2025";

export default function SecurityIndexPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Hero */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <p className="text-sm text-neutral-400">Security</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Security overview</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Product‑level controls for privacy and least privilege. Start here, then dive into detailed
            retention policies and key restrictions.
          </p>
          <p className="mt-2 text-xs text-neutral-500">Updated {UPDATED}</p>
        </div>
      </section>

      {/* Primary guides */}
      <section className="px-6 py-6">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-2">
          <Link
            href="/docs/security/data-retention"
            className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 hover:bg-neutral-900/60"
          >
            <div className="text-sm font-semibold text-neutral-200">Data retention</div>
            <p className="mt-1 text-sm text-neutral-300">
              Content logging is opt‑in; configure retention windows and deletion. Operational metadata is kept for
              reliability, billing, and abuse prevention.
            </p>
          </Link>

          <Link
            href="/docs/security/key-scopes-allowlists"
            className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 hover:bg-neutral-900/60"
          >
            <div className="text-sm font-semibold text-neutral-200">Key scopes &amp; allowlists</div>
            <p className="mt-1 text-sm text-neutral-300">
              Lock keys to minimal scopes and restrict model, origin, and IP access for least‑privilege operation.
            </p>
          </Link>
        </div>
      </section>

      {/* Operational references */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Operational references</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <Link
                href="/docs/api-reference/headers"
                className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-sm hover:bg-neutral-900"
              >
                <div className="font-medium text-neutral-200">API headers</div>
                <p className="mt-1 text-neutral-400">Project authentication, logging toggles, idempotency, and tracing.</p>
              </Link>
              <Link
                href="/docs/api-reference/rate-limits"
                className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-sm hover:bg-neutral-900"
              >
                <div className="font-medium text-neutral-200">Rate limits</div>
                <p className="mt-1 text-neutral-400">Quota semantics &mdash; RPM and TPM &mdash; plus burst behavior.</p>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Related legal */}
      <section className="px-6 pb-16 pt-6">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Related legal</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li>
                <Link className="underline underline-offset-4" href="/legal/security">Security &amp; compliance</Link> &mdash; program controls and audits.
              </li>
              <li>
                <Link className="underline underline-offset-4" href="/legal/dpa">Data Processing Addendum</Link> &mdash; contractual commitments.
              </li>
              <li>
                <Link className="underline underline-offset-4" href="/legal/acceptable-use">Acceptable Use</Link> &mdash; content and usage restrictions.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
