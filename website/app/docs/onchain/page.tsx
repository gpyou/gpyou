export default function OnchainIndexPage() {
  const hero = {
    title: "On-Chain: Spec & Operations",
    kicker: "Chain layer • Docs index",
    blurb:
      "Everything related to GPY on-chain mechanics: token definition, weekly Merkle payouts, " +
      "emissions math, staking/slashing controls, and the governance path from multisig to community-led.",
  };

  const sections = [
    {
      href: "/docs/onchain/gpy-token",
      title: "GPY Token",
      desc:
        "ERC-20 overview and intended utility: unit of account for provider rewards and risk/governance parameters. " +
        "Decimals, roles, and transfer semantics.",
      meta: "Spec • ERC-20",
    },
    {
      href: "/docs/onchain/emissions",
      title: "Emissions",
      desc:
        "Weekly work-rewards flow from signed usage receipts. USD→GPY oracle ρ with bootstrap peg and clamp; " +
        "QoS multipliers and payout share.",
      meta: "Math • Oracle ρ",
    },
    {
      href: "/docs/onchain/merkle-payouts",
      title: "Merkle Payouts",
      desc:
        "Receipts → aggregated leaves → weekly Merkle root on-chain. Claim proofs, events, failure modes, " +
        "and exporter JSON formats.",
      meta: "Contract • Claims",
    },
    {
      href: "/docs/onchain/staking-slashing",
      title: "Staking & Slashing",
      desc:
        "Optional operational bond: higher limits and priority (no passive yield). Slashable offenses, " +
        "quarantine/appeal flows, and dispute hooks.",
      meta: "Policy • Security",
    },
    {
      href: "/docs/onchain/governance-roadmap",
      title: "Governance Roadmap",
      desc:
        "Safety-first launch with timelocks and role gates → measured progression to on-chain proposals " +
        "and parameter changes with transparency.",
      meta: "Process • Roles",
    },
  ];

  const quicklinks = [
    { label: "Start with Emissions →", href: "/docs/onchain/emissions" },
    { label: "How claims work →", href: "/docs/onchain/merkle-payouts" },
    { label: "Operator bond policy →", href: "/docs/onchain/staking-slashing" },
  ];

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      {/* HERO */}
      <section className="px-6 pt-16 pb-8 md:pt-24">
        <div className="mx-auto max-w-5xl">
          <span className="inline-block rounded-full border px-3 py-1 text-xs text-neutral-300 border-neutral-800">
            {hero.kicker}
          </span>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">
            {hero.title}
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">{hero.blurb}</p>

          <div className="mt-5 flex flex-wrap gap-2 text-sm">
            {quicklinks.map((q) => (
              <a
                key={q.href}
                href={q.href}
                className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
              >
                {q.label}
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* CARD DIRECTORY */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-2">
          {sections.map((s) => (
            <a
              key={s.href}
              href={s.href}
              className="group rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:bg-neutral-900/60"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-neutral-50">{s.title}</h2>
                <span className="text-xs text-neutral-400">{s.meta}</span>
              </div>
              <p className="mt-2 text-neutral-300">{s.desc}</p>
              <div className="mt-4 text-sm text-neutral-400 group-hover:underline">
                Read the spec →
              </div>
            </a>
          ))}
        </div>
      </section>

      {/* SYSTEM OVERVIEW (quick refresher) */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h3 className="text-lg font-semibold">How these pieces fit together</h3>
          <ol className="mt-3 list-decimal pl-5 text-neutral-300">
            <li>
              <span className="font-medium">Receipts:</span> Gateway and
              Provider co-sign usage records for each job (tokens, latency, status).
            </li>
            <li>
              <span className="font-medium">Emissions:</span> Weekly, usage is priced in USD and converted to GPY via ρ (with clamp).
            </li>
            <li>
              <span className="font-medium">Merkle payouts:</span> Aggregator posts the epoch root; providers claim with proofs.
            </li>
            <li>
              <span className="font-medium">Staking/slashing:</span> Optional bond raises limits; fraud/QoS breaches can quarantine a leaf or slash stake.
            </li>
            <li>
              <span className="font-medium">Governance:</span> Role-gated v1 moves toward on-chain proposals for parameter changes.
            </li>
          </ol>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <a
            href="/docs"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Back to Docs
          </a>
          <a
            href="/docs/onchain/gpy-token"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Token Overview
          </a>
          <a
            href="/docs/onchain/emissions"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Emissions
          </a>
          <a
            href="/docs/onchain/merkle-payouts"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Merkle Payouts
          </a>
          <a
            href="/docs/onchain/staking-slashing"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Staking & Slashing
          </a>
          <a
            href="/docs/onchain/governance-roadmap"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Governance Roadmap
          </a>
        </div>
      </section>
    </main>
  );
}
