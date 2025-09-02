// app/investors/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "Investors — GPYou",
  description: "Plain-English overview of GPYou: what it is, how it works, why it is different.",
};

export default function InvestorsOverviewPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ investors: "Investors" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Investors</h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            GPYou is a decentralized inference network exposing an OpenAI-compatible API and a no-setup Studio. Customers pay in USD via off-chain credits; GPU providers earn GPY for verifiable work. Weekly on-chain Merkle payouts make accounting transparent.
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">How it works</h2>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-neutral-300">
                <li>OpenAI-compatible API + Studio front-end</li>
                <li>Scheduler routes to the nearest healthy provider</li>
                <li>Signed usage receipts &rarr; weekly Merkle payouts</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Read next</h2>
              <ul className="mt-2 space-y-2 text-neutral-300">
                <li><Link className="text-cyan-300 hover:text-cyan-200" href="/investors/token">GPY utility</Link></li>
                <li><Link className="text-cyan-300 hover:text-cyan-200" href="/investors/compliance">Compliance posture</Link></li>
                <li><Link className="text-cyan-300 hover:text-cyan-200" href="/investors/faq">FAQ</Link></li>
                <li><Link className="text-cyan-300 hover:text-cyan-200" href="/network">Network</Link></li>
                <li><Link className="text-cyan-300 hover:text-cyan-200" href="/status">Status</Link></li>
              </ul>
            </div>
          </div>

          <p className="mt-6 text-sm text-neutral-500">
            This page is informational only and not an offer to sell tokens or securities.
          </p>
        </div>
      </section>
    </main>
  );
}
