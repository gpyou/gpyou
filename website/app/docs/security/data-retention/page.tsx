// ===== File: app/docs/security/data-retention/page.tsx
import Link from "next/link";

const UPDATED = "August 26, 2025";

export default function DataRetentionPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Hero */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <p className="text-sm text-neutral-400">Security</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Data retention</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Privacy by default. We do not use Customer Content to train models unless you explicitly opt in. Content
            logging is off by default and retention is configurable per‑project, with optional per‑request overrides.
          </p>
          <p className="mt-2 text-xs text-neutral-500">Updated {UPDATED}</p>
        </div>
      </section>

      {/* At a glance */}
      <section className="px-6 py-6">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm font-medium text-neutral-200">No training by default</div>
            <p className="mt-1 text-sm text-neutral-300">Customer Content is not used to train models unless opted in.</p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm font-medium text-neutral-200">Content logging is opt‑in</div>
            <p className="mt-1 text-sm text-neutral-300">Bodies are not logged unless enabled in project settings or via API headers.</p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm font-medium text-neutral-200">Configurable retention</div>
            <p className="mt-1 text-sm text-neutral-300">Choose strict (no bodies), 7‑day, or 30‑day windows; delete anytime.</p>
          </div>
        </div>
      </section>

      {/* Policy details */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 id="defaults" className="text-xl font-semibold">Defaults</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">Operational metadata:</span> request time, region, model id, token counts, status codes, and receipt hashes are retained for abuse prevention, billing, and reliability. Typical window is 30 days; some financial records may be kept longer where legally required.</li>
              <li><span className="font-medium">Content bodies (prompts/outputs):</span> not logged by default. If you enable content logging for debugging, you can select a retention window per project.</li>
              <li><span className="font-medium">Receipts:</span> signed usage receipts contain metadata only; no content bodies are stored in receipts.</li>
            </ul>

            <h2 id="controls" className="mt-6 text-xl font-semibold">Controls</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">Project settings:</span> toggle content logging and set the retention window (e.g., none/7d/30d).</li>
              <li><span className="font-medium">Per‑request override:</span> you can override logging/retention via API headers when needed. See <Link href="/docs/api-reference/headers" className="underline underline-offset-4">API Headers</Link> for exact names.</li>
              <li><span className="font-medium">Selective redaction:</span> secrets and auth tokens are always redacted. You may specify additional JSON paths/field names to mask when logging is enabled.</li>
            </ul>

            <h2 id="deletion" className="mt-6 text-xl font-semibold">Deletion &amp; purge</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">On‑demand purge:</span> delete content logs at any time from the dashboard. Operational metadata may be retained to meet legal obligations.</li>
              <li><span className="font-medium">Backups:</span> backups are encrypted at rest and cycle out on a rolling schedule. Deleted items fall out of backups within the standard backup window.</li>
              <li><span className="font-medium">Legal hold:</span> if required by law, certain records may be preserved beyond configured windows.</li>
            </ul>

            <h2 id="storage" className="mt-6 text-xl font-semibold">Storage, encryption &amp; regions</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">In transit:</span> TLS 1.2+ for all control/data planes.</li>
              <li><span className="font-medium">At rest:</span> encryption for logs and receipts; secrets stored in a dedicated secrets manager.</li>
              <li><span className="font-medium">Region pinning:</span> request processing can be constrained by region; logs follow processing region unless otherwise required.</li>
            </ul>

            <h2 id="contact" className="mt-6 text-xl font-semibold">Questions</h2>
            <p className="mt-2 text-sm text-neutral-300">
              For DPA terms or subprocessors, see <Link href="/legal/security" className="underline underline-offset-4">Security</Link> and <Link href="/legal/dpa" className="underline underline-offset-4">DPA</Link>. For custom retention policies, contact support.
            </p>
          </div>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-500">
          <p>Note: this page describes product‑level retention controls. Legal retention disclosures live under <Link className="underline underline-offset-4" href="/legal">Legal</Link>.</p>
        </div>
      </section>
    </main>
  );
}