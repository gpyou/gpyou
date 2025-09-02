// ===== File: app/docs/security/key-scopes-allowlists/page.tsx
import Link from "next/link";

type ScopeRow = { scope: string; appliesTo: string; notes: string };

const UPDATED2 = "August 26, 2025";
const SCOPES: ScopeRow[] = [
  { scope: "chat.write", appliesTo: "Chat Completions", notes: "Send chat requests and receive outputs." },
  { scope: "embeddings.write", appliesTo: "Embeddings", notes: "Create embeddings vectors." },
  { scope: "models.read", appliesTo: "Catalog", notes: "List models, packs, and metadata." },
  { scope: "receipts.read", appliesTo: "Billing", notes: "Read usage receipts and summaries." },
  { scope: "webhooks.read", appliesTo: "Events", notes: "Manage webhook endpoints and view deliveries." },
  { scope: "admin.keys", appliesTo: "Admin", notes: "Create/rotate/revoke keys for the project." },
];

export default function KeyScopesAllowlistsPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Hero */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <p className="text-sm text-neutral-400">Security</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Key scopes &amp; allowlists</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Lock keys to the minimum necessary permissions and surface area. Combine <span className="font-mono">scopes</span> with
            model, origin, and IP allowlists to enforce least privilege and reduce blast radius.
          </p>
          <p className="mt-2 text-xs text-neutral-500">Updated {UPDATED2}</p>
        </div>
      </section>

      {/* Scopes table */}
      <section className="px-6 py-6">
        <div className="mx-auto max-w-6xl">
          <div className="overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Scope</th>
                  <th className="px-4 py-3 text-left font-medium">Applies to</th>
                  <th className="px-4 py-3 text-left font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {SCOPES.map((r) => (
                  <tr key={r.scope} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 font-mono text-neutral-200">{r.scope}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.appliesTo}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">Create keys with the smallest set needed for your integration. Rotate regularly.</p>
        </div>
      </section>

      {/* Allowlists */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 id="model-allowlist" className="text-xl font-semibold">Model allowlist (per key)</h2>
            <p className="mt-2 text-sm text-neutral-300">
              Restrict which models a key can access. Use full repo names (e.g., <span className="font-mono">meta-llama/Llama-3.1-8B-Instruct</span>) or
              simple wildcards (e.g., <span className="font-mono">meta-llama/*</span>). Requests for disallowed models are rejected.
            </p>
            <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`// Example (Dashboard → Key settings)
allowed_models: [
  "meta-llama/Llama-3.1-8B-Instruct",
  "mistralai/Mixtral-8x7B-Instruct-v0.1"
]`}</pre>
            </div>

            <h2 id="origin-allowlist" className="mt-6 text-xl font-semibold">Origin allowlist (browser)</h2>
            <p className="mt-2 text-sm text-neutral-300">
              If you expose keys to the browser, lock them to trusted origins. Preflight checks enforce the list and
              block other websites from using your key.
            </p>
            <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`allowed_origins: [
  "https://app.example.com",
  "https://staging.example.com"
]`}</pre>
            </div>

            <h2 id="ip-allowlist" className="mt-6 text-xl font-semibold">IP allowlist (server‑to‑server)</h2>
            <p className="mt-2 text-sm text-neutral-300">
              For backend integrations, restrict by IP/CIDR. Requests from non‑listed addresses are rejected at the edge.
            </p>
            <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`allowed_ips: [
  "203.0.113.0/24",
  "2001:db8::/32"
]`}</pre>
            </div>

            <h2 id="audience" className="mt-6 text-xl font-semibold">Audience &amp; environment</h2>
            <p className="mt-2 text-sm text-neutral-300">
              Keys are project‑scoped. Use separate keys for production and staging. Prefer server‑side usage; for
              browser apps, issue short‑lived tokens from your backend and apply origin allowlists.
            </p>

            <h2 id="rotation" className="mt-6 text-xl font-semibold">Rotation &amp; monitoring</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
              <li>Rotate keys periodically and on any suspected exposure.</li>
              <li>Tag requests with <span className="font-mono">X-Client-Request-Id</span> and <span className="font-mono">X-User-Tag</span> to improve auditability.</li>
              <li>Use dashboard analytics to watch for spikes or model access that deviates from the allowlist intent.</li>
            </ul>

            <div className="mt-6 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`// Example: minimal server key
scopes: ["chat.write"],
allowed_models: ["meta-llama/Llama-3.1-8B-Instruct"],
allowed_ips: ["203.0.113.0/24"],
rate_limit: { rpm: 120, burst: 60 }`}</pre>
            </div>

            <p className="mt-3 text-xs text-neutral-500">
              See <Link href="/docs/api-reference/headers" className="underline underline-offset-4">API Headers</Link> for request metadata and receipts, and <Link href="/docs/api-reference/rate-limits" className="underline underline-offset-4">Rate Limits</Link> for quota semantics.
            </p>
          </div>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-500">
          <p>For key lifecycle automation, a future <span className="font-mono">/v1/keys</span> API will allow programmatic create/rotate/revoke.</p>
        </div>
      </section>
    </main>
  );
}