export default function GovernanceRoadmapPage() {
  const hero = {
    title: "Governance Roadmap — Safety-first → Community-led",
    kicker: "On-chain module • Arbitrum",
    blurb:
      "We start with guarded, policy-gated operations (multisig + timelocks) and evolve toward " +
      "transparent, community-driven parameter changes and upgrades. Scope stays narrow: risk and " +
      "safety parameters for payouts, oracles, and provider policy—not business operations.",
  };

  const phases = [
    {
      t: "v1 – Guarded launch",
      d: "Operational safety first: multisig guardianship, role-gated posters/oracle-setters, short timelocks, public disclosures.",
    },
    {
      t: "v1.5 – Signaling",
      d: "Off-chain signaling (e.g., Snapshot) on parameter changes; results recorded alongside on-chain actions for audit.",
    },
    {
      t: "v2 – On-chain governance",
      d: "Gradual migration of change-requests to on-chain proposals/queuing/exec with longer timelocks and broader participation.",
    },
  ];

  const roles = [
    ["GUARDIAN", "Emergency pause/unpause; can freeze new roots and claims under strict scope/timelocks."],
    ["POSTER", "Posts weekly Merkle roots + EpochMeta after audit; cannot re-post once claims begin."],
    ["ARBITER", "Quarantine/haircut leaf or slash stake for fraud/hard QoS breaches (with evidence trail)."],
    ["ORACLE_SETTER", "Sets epoch ρ (USD→GPY) source & value; clamp flag is recorded on-chain."],
    ["TREASURY", "Policy-gated spending within hard caps (no public sales by issuer)."],
    ["UPGRADER", "Proxy upgrade authority behind a timelock; simulation + audit notes required in calldata."],
  ];

  const params = [
    ["Oracle & emissions", "ρ source (peg/TWAP-VWAP), ±10% clamp, payout_share, QoS bounds, claim window days."],
    ["Merkle payouts", "Poster role address, epoch cadence, reorg/rollback policy, proof verifier implementation version."],
    ["Provider policy", "QoS bands (uptime/error/latency), scheduler weights, PoAv/PoI challenge cadence."],
    ["Staking & slashing", "Unbonding period, max slash per incident, ban durations, appeal window/timelock."],
    ["Treasury policy", "Per-epoch spend caps, allowed destinations (audits, infra, grants), disclosure requirements."],
    ["Rebates & grants", "Usage-tied rebate budgets, milestone-based grant approvals and vesting."],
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
            <a
              href="/docs/onchain/gpy-token"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Token overview
            </a>
            <a
              href="/docs/onchain/emissions"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Emissions
            </a>
            <a
              href="/docs/onchain/merkle-payouts"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Merkle payouts
            </a>
            <a
              href="/docs/onchain/staking-slashing"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Staking & Slashing
            </a>
          </div>
        </div>
      </section>

      {/* PHASES */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {phases.map(({ t, d }) => (
            <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">{t}</div>
              <div className="mt-1 text-neutral-200">{d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* PRINCIPLES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Principles</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li><span className="font-medium">Security first:</span> payouts depend on receipts & Merkle proofs; governance must not jeopardize claims integrity.</li>
            <li><span className="font-medium">Minimal, auditable scope:</span> govern risk/safety parameters, not product decisions.</li>
            <li><span className="font-medium">Compliance-aware:</span> no public GPY sales by the issuer; treasury is policy-gated; all customer revenue via Stripe credits.</li>
            <li><span className="font-medium">Transparency:</span> disclose ρ source/value, clamp flags, and change logs on-chain and in docs.</li>
          </ul>
        </div>
      </section>

      {/* ROLES & PERMISSIONS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Roles & permissions (v1)</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {roles.map(([role, desc]) => (
              <div key={role} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm font-medium">{role}</div>
                <div className="mt-1 text-neutral-300">{desc}</div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Conceptual interfaces</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// Pause scope is narrow: root posting + claims; never destroys state
interface IGuardian {
  function pause() external;
  function unpause() external;
}

interface IPoster {
  function postEpoch(uint256 epoch, bytes32 root, EpochMeta calldata meta) external;
}

interface IOracleSetter {
  function setRho(uint256 epoch, uint256 rhoUsdPerGpy, bool clamped, bytes calldata sourceMeta) external;
}

interface IArbiter {
  function quarantineLeaf(uint256 epoch, address provider, uint256 newAmountWei, bytes32 reason) external;
  function slash(address provider, uint256 amountWei, bytes32 reason) external;
}`}</pre>
          </div>
        </div>
      </section>

      {/* GOVERNED PARAMETERS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Governed parameters (initial set)</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {params.map(([k, v]) => (
              <div key={k} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm font-medium">{k}</div>
                <div className="mt-1 text-neutral-300">{v}</div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Example: oracle policy update</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`proposal: {
  title: "Adjust oracle clamp to ±8%",
  motivation: "Reduce payout volatility while markets mature",
  spec_change: { clamp_pct: 0.08 },
  checks: ["simulate epoch e..e+4 under backfilled quotes", "publish clamp flag stats"],
  timelock: "48h",
}`}</pre>
          </div>
        </div>
      </section>

      {/* EMERGENCY PROCESS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Emergency pause (scope & flow)</h2>
          <ol className="mt-2 list-decimal pl-5 text-neutral-300">
            <li><span className="font-medium">Trigger:</span> detected fraud, oracle incident, or Merkle construction bug.</li>
            <li><span className="font-medium">Action:</span> GUARDIAN calls <span className="font-mono">pause()</span> → blocks new <span className="font-mono">postEpoch</span> and <span className="font-mono">claim</span>; storage untouched.</li>
            <li><span className="font-medium">Remediation:</span> quarantine/adjust affected leaves; publish postmortem and tests.</li>
            <li><span className="font-medium">Resume:</span> after timelock and disclosures, <span className="font-mono">unpause()</span> and proceed.</li>
          </ol>
          <p className="mt-3 text-xs text-neutral-500">
            Claims already executed remain final. Pauses are time-bounded and disclosed with reason codes.
          </p>
        </div>
      </section>

      {/* UPGRADE PATH */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Upgrade path</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li><span className="font-medium">Proxy + timelock:</span> UUPS/Transparent proxy with a minimum 48h timelock and simulation artifacts attached.</li>
            <li><span className="font-medium">Backwards-compat:</span> storage layout freezes; new logic must preserve Merkle/claim semantics.</li>
            <li><span className="font-medium">Progression to v2:</span> move parameter changes and certain role admin ops into on-chain proposals with quorum/thresholds.</li>
          </ul>
        </div>
      </section>

      {/* COMPLIANCE NOTE */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Compliance snapshot (U.S.)</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Treasury is policy-gated; no public GPY sales by the issuer.</li>
            <li>Customer revenue flows via Stripe credits (USD), separate from GPY emissions.</li>
            <li>Governance concerns risk parameters and safety—not financial promises or token sale mechanics.</li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <a
            href="/docs/onchain/emissions"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Back: Emissions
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
        </div>
      </section>
    </main>
  );
}
