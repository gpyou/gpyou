// app/investors/token/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "GPY Token — Investors — GPYou",
  description: "Utility of GPY: provider rewards, usage-tied rebates, and future governance hooks.",
};

export default function InvestorsTokenPage() {
  const ALLOCATION = [
    { label: "Provider Rewards", pct: 50 },
    { label: "Founders & Core Contributors", pct: 20 },
    { label: "Ecosystem & Grants", pct: 10 },
    { label: "User Growth & Usage Rebates", pct: 10 },
    { label: "Treasury Reserve (non-selling)", pct: 7.5 },
    { label: "Reg D Runway Pool (accredited)", pct: 2.5 },
  ];

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ investors: "Investors", token: "GPY Token" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">GPY utility</h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            GPY compensates providers for verifiable work and powers usage-tied rebates. It anchors reputation, slashing hooks, and future protocol governance when the network is sufficiently decentralized.
          </p>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold">Allocation (fixed supply, 1,000,000,000)</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {ALLOCATION.map((a) => (
                <li key={a.label} className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                  <span className="text-neutral-300">{a.label}</span>
                  <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-neutral-200">{a.pct}%</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              Issuer does not seed public exchange liquidity; any market formation is third-party led.
            </p>
          </div>

          <div className="mt-6 text-sm text-neutral-300">
            <Link className="text-cyan-300 hover:text-cyan-200" href="/docs/onchain/gpy-token">Read the on-chain docs</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
