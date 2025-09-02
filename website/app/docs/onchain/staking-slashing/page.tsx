export default function StakingSlashingPage() {
  const hero = {
    title: "Staking & Slashing — Operational Bonds, QoS, and Fraud Controls",
    kicker: "On-chain module • Arbitrum",
    blurb:
      "Providers may post GPY as an operational bond. Stake is never required to earn, but enables higher limits and faster scheduling. " +
      "Severe QoS violations and fraud can quarantine a payout leaf or slash posted stake.",
  };

  const policy = {
    minStake: "0 GPY required (optional bond)",
    recStakeT1: "5,000 GPY (Trust Tier 1 defaults)",
    unbonding: "14-day cooldown, 7-day withdraw window",
    claimWindow: "90 days after epoch post",
    maxSlashIncident: "up to 50% per incident; 100% for proven fraud",
    banDuration: "90 days (repeat or egregious fraud)",
  };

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
          </div>
        </div>
      </section>

      {/* TL;DR */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {[
            ["Required?", "No — stake is optional"],
            ["Why stake?", "Higher caps, priority, faster dispute clears"],
            ["Slashable?", "Yes — fraud & hard QoS breaches"],
          ].map(([t, d]) => (
            <div
              key={t}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5"
            >
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                {t}
              </div>
              <div className="mt-1 text-xl font-semibold text-neutral-50">
                {d}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* INCENTIVE MODEL */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Incentive model (compliance-safe)</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              <span className="font-medium">No passive yield:</span> staking
              is an operational bond, not an investment product.
            </li>
            <li>
              <span className="font-medium">What you get for staking:</span>{" "}
              higher concurrent jobs, larger model cache allowance, priority in
              scheduling queues, faster dispute resolutions.
            </li>
            <li>
              <span className="font-medium">What you don’t get:</span> extra
              GPY “interest” just for locking tokens.
            </li>
          </ul>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Default policy</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`min_stake: ${policy.minStake}
recommended_stake_tier1: ${policy.recStakeT1}
unbonding_period: ${policy.unbonding}
claim_window: ${policy.claimWindow}
max_slash_per_incident: ${policy.maxSlashIncident}
ban_duration: ${policy.banDuration}`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Scheduling weight (concept)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// weight in the scheduler
weight = QoSScore * ln(1 + staked_gpy) * availabilityFactor

// QoSScore is banded by uptime, error rate, p95 latency
// availabilityFactor boosts providers with PoAv & recent PoI passes`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* EVIDENCE & CHALLENGES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Evidence & challenge flows</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold">Proof-of-Availability (PoAv)</h3>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li>Hourly heartbeats with GPU inventory & model cache digest.</li>
                <li>Missed heartbeats decay scheduling weight; persistent misses can quarantine leaves.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold">Proof-of-Inference (PoI)</h3>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li>Random challenge jobs with signed nonce and expected checksum.</li>
                <li>Latency and output are verified; failures reduce QoS or trigger disputes.</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Receipt integrity</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// Each usage record is co-signed:
hash = keccak256( abi.encodePacked(request_id, metrics, Cin, Cout, ts) )
require( ecrecover(hash, gateway_sig) == GATEWAY && ecrecover(hash, provider_sig) == provider );`}</pre>
          </div>
        </div>
      </section>

      {/* SLASHABLE OFFENSES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Slashable offenses & penalties</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Fraud vectors</div>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li>Forged receipts or tampered signatures.</li>
                <li>Faked outputs on PoI challenges.</li>
                <li>Hardware misreporting (e.g., spoofed VRAM/GPU model).</li>
              </ul>
              <p className="mt-2 text-xs text-neutral-500">
                Egregious fraud may zero the epoch leaf and slash 100% of posted stake.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Hard QoS breaches</div>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li>Uptime &lt; 95% over the epoch after warnings.</li>
                <li>Error rate &gt; 2% on successful routing.</li>
                <li>p95 latency beyond tier bands for sustained periods.</li>
              </ul>
              <p className="mt-2 text-xs text-neutral-500">
                QoS breaches typically quarantine or haircut the leaf; repeated breaches are slashable.
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Penalty schedule (example)</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// severity points accumulate over 30 days
// fraud: +100; forged PoI: +80; repeated QoS breach: +30 each
// haircuts reduce claim; slashes take from stake
if (points >= 100) { slash = 1.00; ban = 90d; }
else if (points >= 80) { slash = 0.50; quarantine = true; }
else if (points >= 50) { haircut_claim = 0.25; }
else { warning(); }`}</pre>
          </div>
        </div>
      </section>

      {/* CONTRACT SURFACE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Contract surface (conceptual ABI)</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Staking</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`function stake(uint256 amountWei) external;
function beginUnstake(uint256 amountWei) external; // starts cooldown
function withdraw() external; // after cooldown
event Staked(address indexed provider, uint256 amountWei);
event UnstakeBegun(address indexed provider, uint256 amountWei, uint64 availableAt);
event Withdrawn(address indexed provider, uint256 amountWei);`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Quarantine & slashing</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// Allows payouts module / multisig to zero or haircut a leaf before claims
function quarantineLeaf(uint256 epoch, address provider, uint256 newAmountWei, bytes32 reason) external onlyRole(ARBITER);

// Slash stake for fraud/hard QoS breach
function slash(address provider, uint256 amountWei, bytes32 reason) external onlyRole(ARBITER);

event LeafQuarantined(uint256 indexed epoch, address indexed provider, uint256 newAmountWei, bytes32 reason);
event Slashed(address indexed provider, uint256 amountWei, bytes32 reason);`}</pre>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="text-sm text-neutral-400">Appeals & timelocks</div>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// optional: 48h appeal window with evidence upload; multisig/vote resolves
function submitAppeal(uint256 epoch, bytes calldata evidenceCid) external;
event AppealSubmitted(uint256 indexed epoch, address indexed provider, bytes evidenceCid);`}</pre>
          </div>
        </div>
      </section>

      {/* OPERATIONS & UX */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Operations & UX</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              <span className="font-medium">Dashboard:</span> shows stake,
              limits, QoS score, open disputes, and appeal timers.
            </li>
            <li>
              <span className="font-medium">Limits without stake:</span> lower
              concurrency caps and cache size; still fully eligible for payouts.
            </li>
            <li>
              <span className="font-medium">Key hygiene:</span> staking address
              must match payout address to claim epoch leaves.
            </li>
          </ul>
        </div>
      </section>

      {/* COMPLIANCE NOTE */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Compliance snapshot (U.S.)</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              Staking is an operational bond to support network quality and
              recourse; it does not promise yield.
            </li>
            <li>
              Provider rewards are compensation for services rendered (from
              receipts), independent of whether stake exists.
            </li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <a
            href="/docs/onchain/governance-roadmap"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Next: Governance Roadmap
          </a>
          <a
            href="/docs/onchain/merkle-payouts"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Back: Merkle Payouts
          </a>
        </div>
      </section>
    </main>
  );
}
