// app/docs/providers/overview/page.tsx

import Link from "next/link";

export default function ProvidersOverviewPage() {
  return (
    <main>
      {/* Hero */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Providers — Overview
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Run the GPYou node on your own GPU and earn for verifiable work. Most setups
            connect outbound only (no static IP or port forwarding in typical home networks),
            and you can be online in minutes.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/auth/login"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Get a Node Key
            </Link>
            <Link
              href="/docs/providers/quickstart"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Quickstart guide
            </Link>
          </div>
        </div>
      </section>

      {/* What is a Provider */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              What does a Provider do?
            </h2>
            <p className="mt-2 text-neutral-300">
              Providers supply GPU time to serve API requests from customers via our
              OpenAI-compatible gateway. Jobs are scheduled to your node, you run the
              inference, and both sides sign a usage receipt. Weekly, receipts roll up
              into a Merkle root for on-chain claims.
            </p>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>Outbound connection to the scheduler (no inbound ports in most cases)</li>
              <li>Automatic health checks, model caching, and QoS scoring</li>
              <li>Transparent earnings based on prompt/output tokens served</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              What you’ll need
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>NVIDIA GPU with <span className="font-medium">≥ 24 GB</span> VRAM</li>
              <li>Docker (Linux recommended; Windows works via WSL or Docker Desktop)</li>
              <li>Stable broadband; ability to stay online for long sessions</li>
              <li>Your <span className="font-medium">Node Key</span> from the dashboard</li>
            </ul>
            <p className="mt-3 text-xs text-neutral-500">
              Lower-VRAM cards can join when lighter workloads are available.
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              1) Connect
            </h3>
            <p className="mt-2 text-neutral-300">
              Your node registers with the scheduler using your Node Key, reports GPU
              inventory, and performs a brief health check.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              2) Serve jobs
            </h3>
            <p className="mt-2 text-neutral-300">
              The gateway routes requests. Hot models are pulled or loaded from cache.
              You stream tokens back with low latency.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              3) Get paid
            </h3>
            <p className="mt-2 text-neutral-300">
              Each request produces a signed receipt. Weekly, totals are posted to a
              Merkle tree — claim your GPY with a proof in one transaction.
            </p>
          </div>
        </div>
      </section>

      {/* Earnings snapshot */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Earnings at a glance
          </h2>
          <dl className="mt-3 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            <div>
              <dt className="font-medium">Basis</dt>
              <dd className="text-neutral-300">Prompt + output tokens served (by model tier)</dd>
            </div>
            <div>
              <dt className="font-medium">Quality multiplier</dt>
              <dd className="text-neutral-300">Small ± factor based on uptime &amp; reliability</dd>
            </div>
            <div>
              <dt className="font-medium">Settlement</dt>
              <dd className="text-neutral-300">Weekly Merkle claims; transparent on-chain roots</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-neutral-500">
            Customer billing is in USD credits; GPY is earned by providers and claimed weekly.
          </p>
        </div>
      </section>

      {/* Next steps cards */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["/docs/providers/hardware-requirements", "Hardware requirements", "Supported GPUs, VRAM targets, storage & network guidance."],
            ["/docs/providers/install", "Install & run", "One-line Docker commands and driver/toolkit notes by OS."],
            ["/docs/providers/payouts", "Payouts", "How receipts become weekly GPY claims and how to track earnings."],
            ["/docs/providers/reputation-quality", "Reputation & quality", "Uptime, error rate, latency bands, and how scoring affects payouts."],
            ["/docs/providers/troubleshooting", "Troubleshooting", "Common issues: drivers, CUDA, Docker, connectivity, model downloads."],
            ["/docs/onchain/gpy-token", "On-chain: GPY token", "Emissions, oracle guardrails, and claim proofs."],
          ].map(([href, title, desc]) => (
            <Link
              key={href as string}
              href={href as string}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                {title as string}
              </h3>
              <p className="mt-2 text-sm text-neutral-300">{desc as string}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <h3 className="text-2xl font-semibold">Ready to contribute your GPU?</h3>
          <p className="mt-3 text-neutral-300">
            Sign in to get your Node Key and start earning. You can be up and running in minutes.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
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
              Read Quickstart
            </Link>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Need help? Visit <Link className="underline" href="/status">Status</Link> or see the{" "}
            <Link className="underline" href="/changelog">Changelog</Link>.
          </p>
        </div>
      </section>
    </main>
  );
}
