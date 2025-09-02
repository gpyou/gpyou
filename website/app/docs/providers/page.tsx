// app/docs/providers/page.tsx

import Link from "next/link";

export default function ProvidersDocsIndexPage() {
  return (
    <main>
      {/* Hero */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Provider docs
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Everything you need to run a GPYou node: requirements, install guides,
            payouts, and quality tips. Most setups work behind NAT with no inbound ports.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/auth/login"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Get your Node Key
            </Link>
            <Link
              href="/docs/providers/quickstart"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Quickstart
            </Link>
          </div>
        </div>
      </section>

      {/* Start here path */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Start here
          </h2>
          <ol className="mt-3 grid gap-4 md:grid-cols-5 text-sm">
            {[
              ["/docs/providers/overview", "Overview", "What a provider does & how it fits in"],
              ["/docs/providers/hardware-requirements", "Hardware", "GPU/VRAM, storage, network"],
              ["/docs/providers/install", "Install", "One-line Docker, NVIDIA toolkit"],
              ["/docs/providers/reputation-quality", "Quality", "Uptime, latency, error budgets"],
              ["/docs/providers/payouts", "Payouts", "Signed receipts → weekly claims"],
            ].map(([href, title, desc]) => (
              <li
                key={href as string}
                className="rounded-xl border border-neutral-800 bg-neutral-950 p-4"
              >
                <Link href={href as string} className="block">
                  <div className="font-medium">{title as string}</div>
                  <div className="mt-1 text-neutral-400">{desc as string}</div>
                </Link>
              </li>
            ))}
          </ol>

          <div className="mt-6 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-xs uppercase tracking-wide text-neutral-400">TL;DR</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`docker run --pull=always -d \\
  --name gpy-provider \\
  --restart=unless-stopped \\
  --gpus all \\
  -e GPYOU_NODE_KEY="gpynode_xxxxxxxxxxxxxxxxx" \\
  -e GPYOU_REGION="us-central" \\
  -v gpy_cache:/var/lib/gpyou/cache \\
  ghcr.io/gpyou/provider:latest`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              Replace the Node Key with yours. Need help? See{" "}
              <Link className="underline" href="/docs/providers/install">
                Install
              </Link>{" "}
              and{" "}
              <Link className="underline" href="/docs/providers/troubleshooting">
                Troubleshooting
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Guides */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            [
              "/docs/providers/quickstart",
              "Quickstart",
              "Fastest path to a live node with Docker.",
            ],
            [
              "/docs/providers/hardware-requirements",
              "Hardware requirements",
              "Supported GPUs, VRAM sizing, storage & network.",
            ],
            [
              "/docs/providers/install",
              "Install & run",
              "OS-specific steps, NVIDIA Container Toolkit tests.",
            ],
            [
              "/docs/providers/payouts",
              "Provider payouts",
              "How receipts become weekly GPY claims.",
            ],
            [
              "/docs/providers/reputation-quality",
              "Reputation & quality",
              "How uptime/latency affect the small QoS multiplier.",
            ],
            [
              "/docs/providers/troubleshooting",
              "Troubleshooting",
              "Drivers, CUDA, Docker, connectivity, cache issues.",
            ],
          ].map(([href, title, desc]) => (
            <Link
              key={href as string}
              href={href as string}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 transition hover:bg-neutral-900/60"
            >
              <h3
                className="text-lg font-semibold"
                style={{ color: "var(--c-verdigris)" }}
              >
                {title as string}
              </h3>
              <p className="mt-2 text-sm text-neutral-300">{desc as string}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Reference */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            On-chain reference (for providers)
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[
              [
                "/docs/onchain/gpy-token",
                "GPY token",
                "Supply, oracle ρₑ, allocations, and claims.",
              ],
              [
                "/docs/onchain/merkle-payouts",
                "Merkle payouts",
                "Weekly roots, leaves, proofs, claim windows.",
              ],
              [
                "/docs/onchain/staking-slashing",
                "Staking & slashing",
                "Rules & safeguards for bonded providers.",
              ],
            ].map(([href, title, desc]) => (
              <div
                key={href as string}
                className="rounded-xl border border-neutral-800 bg-neutral-950 p-4"
              >
                <div className="text-sm font-medium">
                  <Link className="underline" href={href as string}>
                    {title as string}
                  </Link>
                </div>
                <div className="mt-1 text-sm text-neutral-400">{desc as string}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Deep dives are optional for most operators — the dashboard handles claims.
          </p>
        </div>
      </section>

      {/* Help & CTA */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 md:col-span-2">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Need help?
            </h3>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>
                Check <Link className="underline" href="/status">Status</Link> for incidents and{" "}
                <Link className="underline" href="/changelog">Changelog</Link> for releases.
              </li>
              <li>
                See{" "}
                <Link className="underline" href="/docs/providers/troubleshooting">
                  Troubleshooting
                </Link>{" "}
                for common fixes.
              </li>
              <li>Open a ticket from your dashboard with logs and your Node Key (redacted).</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 text-center">
            <h3 className="text-lg font-semibold">Ready to contribute your GPU?</h3>
            <p className="mt-2 text-sm text-neutral-300">
              Sign in to get your Node Key and start earning GPY for verifiable work.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <Link
                href="/auth/login"
                className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
              >
                Become a Provider
              </Link>
              <Link
                href="/docs/providers/quickstart"
                className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
              >
                Quickstart
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer space */}
      <div className="pb-24" />
    </main>
  );
}
