// ===== File: app/providers/faq/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";
import Link from "next/link";

export default function ProvidersFAQPage() {
  const faqs = [
    {
      q: "Who can become a provider?",
      a: (
        <>
          Operators with modern NVIDIA GPUs, consistent connectivity, and the ability to run Docker. See
          <Link className="ml-1 underline underline-offset-4" href="/docs/providers/hardware-requirements">hardware requirements</Link>.
        </>
      ),
    },
    {
      q: "How do payouts work?",
      a: (
        <>
          You earn per output token processed. The system issues signed usage receipts. Payouts are batched and, once
          on‑chain settlement is live, posted via Merkle roots for weekly distribution.
        </>
      ),
    },
    {
      q: "Do I need to stake tokens?",
      a: (
        <>
          A slashing deposit may be required to cover repeated quality violations. Details will be finalized alongside
          the staking & slashing docs. See <Link className="underline underline-offset-4" href="/docs/onchain/staking-slashing">staking & slashing</Link>.
        </>
      ),
    },
    {
      q: "What models will I serve?",
      a: (
        <>
          You can pin a preferred cache set locally. Jobs are routed based on region, cache hit potential, and
          performance. See <Link className="underline underline-offset-4" href="/docs/providers/reputation-quality">reputation & quality</Link>.
        </>
      ),
    },
    {
      q: "What data can flow through my GPU?",
      a: (
        <>
          Only requests that comply with our acceptable use and security standards. See
          <Link className="ml-1 underline underline-offset-4" href="/legal/acceptable-use">acceptable use</Link> and
          <Link className="ml-1 underline underline-offset-4" href="/legal/security">security</Link>.
        </>
      ),
    },
    {
      q: "How do I maximize earnings?",
      a: (
        <>
          Keep your node online, warm the cache for popular models, and pass health tests. Higher reputation improves
          routing consistency. Try the <Link className="underline underline-offset-4" href="/providers/earnings-calculator">earnings calculator</Link>.
        </>
      ),
    },
  ];

  const items = faqs.map((f, i) => (
    <details key={i} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 open:bg-neutral-900/50">
      <summary className="cursor-pointer list-none text-sm font-medium text-neutral-200">{f.q}</summary>
      <div className="mt-2 text-sm text-neutral-300">{f.a}</div>
    </details>
  ));

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs baseHref="/providers" baseLabel="Providers" />

      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Provider FAQ</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Answers to common questions about joining, operating, and getting paid as a GPYou provider.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">
            {items}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/providers/join" className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-800">Join the network</Link>
            <Link href="/providers/download" className="rounded-xl bg-[var(--c-copper)] px-4 py-2 text-sm font-semibold text-black hover:opacity-90">Download agent</Link>
          </div>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">
          <p>
            If something is missing here, open an issue or visit <Link className="underline underline-offset-4" href="/docs/providers/troubleshooting">Troubleshooting</Link>.
          </p>
        </div>
      </section>
    </main>
  );
}
