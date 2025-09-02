// ===== File: app/providers/join/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function ProvidersJoinPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs baseHref="/providers" baseLabel="Providers" />

      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Join the GPYou Provider Network</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Contribute GPU capacity and earn per token processed. No exclusive contracts. You control uptime,
            models, and limits. Install the agent, pass automated health checks, and start receiving jobs.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm font-semibold text-neutral-200">1) Check requirements</div>
              <p className="mt-2 text-sm text-neutral-300">
                Modern NVIDIA GPU (RTX or data‑center class), reliable Internet, and Docker. See detailed
                <Link className="ml-1 underline underline-offset-4 hover:text-neutral-200" href="/docs/providers/hardware-requirements">hardware requirements</Link>.
              </p>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm font-semibold text-neutral-200">2) Install the agent</div>
              <p className="mt-2 text-sm text-neutral-300">
                Follow the <Link className="underline underline-offset-4 hover:text-neutral-200" href="/providers/download">download</Link> guide or the
                <Link className="ml-1 underline underline-offset-4 hover:text-neutral-200" href="/docs/providers/install">provider install docs</Link>. The agent registers your GPU and advertises model cache.
              </p>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm font-semibold text-neutral-200">3) Verify & go live</div>
              <p className="mt-2 text-sm text-neutral-300">
                Health checks verify throughput and correctness. Once green, jobs will begin routing to you
                based on region, model cache state, and reputation.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/providers/download" className="rounded-xl bg-[var(--c-copper)] px-4 py-2 text-sm font-semibold text-black hover:opacity-90">Download agent</Link>
            <Link href="/providers/earnings-calculator" className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-800">Estimate earnings</Link>
            <Link href="/providers/faq" className="rounded-xl border border-neutral-800 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-900">Read FAQ</Link>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">Key benefits</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li>Earn per output token processed; you keep control of your hardware.</li>
                <li>OpenAI‑compatible requests routed by performance, cache hits, and reputation.</li>
                <li>Transparent receipts and weekly Merkle payouts once on‑chain settlement is live.</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">What you will need</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li>NVIDIA driver + Docker with <code className="rounded bg-neutral-800 px-1 py-0.5">--gpus all</code> support.</li>
                <li>Public IPv4/IPv6 or stable NAT with inbound allowed for job streams.</li>
                <li>Willingness to pass periodic health tests and model validation checks.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">
          <p>
            Notes: the agent supports multiple GPUs per host. Reputation and quality signals protect customers
            and help top‑performing providers earn more consistent routing.
          </p>
        </div>
      </section>
    </main>
  );
}