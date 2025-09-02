// app/docs/providers/reputation-quality/page.tsx

import Link from "next/link";

export default function ProvidersReputationQualityPage() {
  return (
    <main>
      {/* Header */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Reputation &amp; quality (QoS)
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Each node has a lightweight reputation score that nudges payouts up or down
            based on reliability and responsiveness. The baseline is{" "}
            <span className="font-medium">1.00</span>. Small adjustments are bounded to{" "}
            <span className="font-medium">0.90–1.10×</span> and multiply your weekly
            earnings. Keep your node healthy to stay at or above 1.00.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs/providers/payouts"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              How payouts use QoS
            </Link>
            <Link
              href="/docs/providers/troubleshooting"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Troubleshooting guide
            </Link>
          </div>
        </div>
      </section>

      {/* Score overview */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            How the QoS score works
          </h2>
          <p className="mt-2 text-neutral-300">
            We compute a rolling score from a few operational signals. It’s simple,
            transparent, and resilient to short hiccups. New nodes get a short “warm-up”
            period where penalties are softened.
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Formula (conceptual)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// inputs are normalized to 0..1 (1=best)
QoS = clamp( 0.40*Uptime
           + 0.25*Latency
           + 0.20*ErrorFree
           + 0.10*Acceptance
           + 0.05*Drains,
           0.90, 1.10 )`}</pre>
              <ul className="mt-2 list-disc pl-5 text-xs text-neutral-400">
                <li><span className="font-medium">Uptime:</span> scheduled time actually available</li>
                <li><span className="font-medium">Latency:</span> p95 vs tier SLO bands</li>
                <li><span className="font-medium">ErrorFree:</span> 5xx + timeouts avoided</li>
                <li><span className="font-medium">Acceptance:</span> jobs accepted vs offered</li>
                <li><span className="font-medium">Drains:</span> graceful drains vs hard drops</li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Windows &amp; bounds</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">Window:</span> 7-day rolling</li>
                <li><span className="font-medium">Min activity:</span> ≥ 6 hours served</li>
                <li><span className="font-medium">New node grace:</span> first 24 hours cap penalties at −2%</li>
                <li><span className="font-medium">Clamp:</span> final multiplier in <span className="font-mono">[0.90, 1.10]</span></li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* SLO bands */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl grid gap-6 md:grid-cols-3">
          {[
            ["Uptime", "≥ 95% target", [
              "≥ 99% → 1.10",
              "97–99% → 1.05",
              "95–97% → 1.00",
              "92–95% → 0.97",
              "< 92% → 0.94"
            ]],
            ["p95 latency (by tier)", "Measured per model tier", [
              "Nano ≤ 900ms → 1.05",
              "Small ≤ 700ms → 1.05",
              "Large ≤ 650ms → 1.05",
              "Within +20% → 1.00",
              "Beyond +40% → 0.95"
            ]],
            ["Errors & timeouts", "HTTP 5xx + cancellations", [
              "≤ 0.2% → 1.04",
              "0.2–0.5% → 1.02",
              "0.5–1.0% → 1.00",
              "1.0–2.0% → 0.98",
              "> 2.0% → 0.95"
            ]],
          ].map(([title, subtitle, bands]) => (
            <div key={title as string} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                {title as string}
              </h3>
              <p className="mt-1 text-sm text-neutral-400">{subtitle as string}</p>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                {(bands as string[]).map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Operational signals */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            What we measure (and how to improve)
          </h2>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h4 className="font-medium">Acceptance &amp; drains</h4>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">Acceptance:</span> accept jobs you can complete; decline quickly when overloaded.</li>
                <li><span className="font-medium">Graceful drain:</span> before reboots/updates, put the agent in <span className="font-mono">drain</span> mode to finish in-flight work.</li>
                <li><span className="font-medium">Backpressure:</span> the agent auto-throttles; avoid manual “kill -9”.</li>
              </ul>
              <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-900 p-3 text-sm text-neutral-200">{`# Examples (subject to image release notes)
docker exec gpy-provider gpyctl drain enable
docker exec gpy-provider gpyctl drain status
docker exec gpy-provider gpyctl drain disable`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h4 className="font-medium">Latency &amp; throughput</h4>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Keep VRAM headroom (~10–20%) to avoid paging.</li>
                <li>Prefer NVMe for model cache; prefetch hot models.</li>
                <li>Use wired Ethernet; minimize packet loss/jitter.</li>
                <li>Watch temps; avoid thermal throttling.</li>
              </ul>
              <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-900 p-3 text-sm text-neutral-200">{`# Quick checks
nvidia-smi                           # thermals, clocks, util
docker logs -f gpy-provider          # request timing
docker exec gpy-provider curl -s localhost:8080/health`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h4 className="font-medium">Error avoidance</h4>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Stay on production NVIDIA drivers (no beta) compatible with CUDA 12.x.</li>
                <li>Verify NVIDIA Container Toolkit after upgrades.</li>
                <li>Avoid force-stopping the container mid-request.</li>
                <li>Keep system clock synced (chrony/NTP).</li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h4 className="font-medium">Healthy model cache</h4>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Provision enough NVMe so hot models don’t churn.</li>
                <li>Let the agent prefetch; don’t clear cache unless needed.</li>
                <li>Use modern filesystems (ext4/XFS) on SSDs only.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Earnings impact examples */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Earnings impact (examples)
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {[
              ["Solid baseline", "Uptime 97%, p95 in band, errors 0.4%", "QoS ≈ 1.03×"],
              ["Excellent node", "Uptime 99.2%, p95 well under band, errors 0.1%", "QoS ≈ 1.08–1.10×"],
              ["Needs attention", "Uptime 93%, p95 +35%, errors 1.5%", "QoS ≈ 0.95–0.97×"],
            ].map(([title, detail, mult]) => (
              <div key={title as string} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm font-medium">{title as string}</div>
                <div className="mt-1 text-sm text-neutral-300">{detail as string}</div>
                <div className="mt-2 text-xs text-neutral-400">Multiplier: {mult as string}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            QoS is intentionally a small factor. Most income comes from tokens served.
          </p>
        </div>
      </section>

      {/* Suspensions & quarantine */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Quarantine &amp; automatic recovery
          </h2>
          <p className="mt-2 text-neutral-300">
            If a node repeatedly fails health checks or exceeds error/timeout thresholds,
            the scheduler may temporarily quarantine it (no new jobs). You’ll see this in
            your dashboard with recommended fixes.
          </p>
          <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
            <li><span className="font-medium">Auto-exit:</span> pass health checks for a steady interval (e.g., 30–60 min).</li>
            <li><span className="font-medium">Manual drain:</span> use <span className="font-mono">gpyctl drain</span> before maintenance.</li>
            <li><span className="font-medium">Receipts:</span> already-completed work still counts toward payouts.</li>
          </ul>
          <p className="mt-3 text-xs text-neutral-500">
            Severe or repeated issues can escalate to longer cooldowns.
          </p>
        </div>
      </section>

      {/* FAQ & links */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              FAQ
            </h2>
            <div className="mt-3 space-y-3 text-neutral-300">
              <div>
                <div className="font-medium">Does reputation ever slash my tokens?</div>
                <p className="text-neutral-400">
                  No. QoS only nudges your multiplier within ±10% on weekly earnings. For
                  on-chain penalties related to staking, see{" "}
                  <Link className="underline" href="/docs/onchain/staking-slashing">
                    Staking &amp; slashing
                  </Link>
                  .
                </p>
              </div>
              <div>
                <div className="font-medium">Do I need a static IP or open ports?</div>
                <p className="text-neutral-400">
                  No. Typical setups connect outbound only. See{" "}
                  <Link className="underline" href="/docs/providers/install">Install &amp; run</Link>.
                </p>
              </div>
              <div>
                <div className="font-medium">How fast do changes reflect?</div>
                <p className="text-neutral-400">
                  Most metrics update continuously and roll into the 7-day window. Expect
                  multi-hour stabilization after major fixes.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Next steps
            </h3>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>
                Review{" "}
                <Link className="underline" href="/docs/providers/payouts">
                  Provider payouts
                </Link>
                .
              </li>
              <li>
                Dive into{" "}
                <Link className="underline" href="/docs/onchain/merkle-payouts">
                  Merkle payouts
                </Link>{" "}
                for roots &amp; proofs.
              </li>
              <li>
                Fix issues with{" "}
                <Link className="underline" href="/docs/providers/troubleshooting">
                  Troubleshooting
                </Link>
                .
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Footer CTA */}
      <section className="px-6 pb-24">
        <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <h3 className="text-2xl font-semibold">Keep your multiplier at 1.00+</h3>
          <p className="mt-3 text-neutral-300">
            Stay within SLO bands, drain before maintenance, and let the cache warm. You’ll
            earn the baseline — and often a small bonus — every week.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link
              href="/docs/providers/troubleshooting"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Troubleshooting
            </Link>
            <Link
              href="/docs/providers/payouts"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              How payouts work
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
