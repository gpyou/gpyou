"use client";

import { useMemo, useState } from "react";

type OSKey = "linux" | "wsl" | "windows-docker";

export default function ProvidersPage() {
  const [os, setOs] = useState<OSKey>("linux");
  const [region, setRegion] = useState("us-central");
  const [friendlyName, setFriendlyName] = useState("my-gpu-rig");
  const [nodeKey, setNodeKey] = useState("GPYOU_NODE_KEY"); // placeholder until Dashboard issues keys

  const volumePath = useMemo(() => {
    if (os === "linux") return "/var/lib/gpyou";
    if (os === "wsl") return "/mnt/c/gpyou-node";
    return "C:\\gpyou-node";
  }, [os]);

  const dockerCmd = useMemo(() => {
    // Image name is a placeholder—adjust to your actual registry when ready.
    const image = "ghcr.io/gpyou-network/node:latest";
    const volFlag = os === "windows-docker"
      ? `-v "${volumePath}":/data`
      : `-v ${volumePath}:/data`;

    return [
      "docker run --gpus all -it -d --restart unless-stopped \\",
      `  -e NODE_KEY=${nodeKey} \\`,
      `  -e NODE_NAME=${friendlyName} \\`,
      `  -e REGION=${region} \\`,
      `  -v /var/run/docker.sock:/var/run/docker.sock \\`,
      `  ${volFlag} \\`,
      `  ${image}`,
    ].join("\n");
  }, [os, nodeKey, friendlyName, region, volumePath]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      alert("Copied!");
    } catch {
      alert("Press Ctrl/Cmd+C to copy.");
    }
  }

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Hero */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-2">
          <div>
            <h1 className="text-3xl font-semibold md:text-4xl">Have a GPU? Earn with GPYou.</h1>
            <p className="mt-4 text-neutral-300">
              Turn your idle GPU time into income. Join in minutes with a single Docker command. You’ll get paid
              for every token you help generate, with clear weekly payouts.
            </p>
            <ul className="mt-5 space-y-2 text-sm text-neutral-400">
              <li>• Simple setup — outbound connection only (no complex network changes in most homes)</li>
              <li>• Transparent: signed usage receipts and a clear earnings page</li>
              <li>• Fair: quality bonuses for great uptime and reliability</li>
            </ul>

            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="/auth/login"
                className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
              >
                Get a Node Key
              </a>
              <a
                href="/docs/quickstart"
                className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
              >
                Read Quickstart
              </a>
            </div>
          </div>

          {/* Requirements card */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>What you’ll need</h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>NVIDIA GPU with <span className="font-medium">≥ 24 GB</span> VRAM (4090/5090, RTX 6000 Ada, etc.)</li>
              <li>Docker installed (Linux recommended; Windows works via WSL or Docker Desktop)</li>
              <li>Stable broadband and ability to stay online for long sessions</li>
              <li>A <span className="font-medium">Node Key</span> from your GPYou dashboard</li>
            </ul>
            <p className="mt-3 text-xs text-neutral-500">
              Tip: Lower-VRAM cards can still join when lighter workloads are available.
            </p>
          </div>
        </div>
      </section>

      {/* 3-step setup */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["1. Sign in", "Create an account and grab your Node Key from the dashboard."],
            ["2. Pick your OS", "Linux is ideal. Windows works via WSL or Docker Desktop."],
            ["3. Run the command", "Start the container and you’re on the network."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
              <p className="mt-2 text-neutral-300">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Command builder */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-semibold">One-line Docker</h2>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-neutral-400">OS:</span>
              {[
                ["linux", "Linux"],
                ["wsl", "Windows (WSL)"],
                ["windows-docker", "Windows (Docker)"],
              ].map(([k, label]) => {
                const active = os === (k as OSKey);
                return (
                  <button
                    key={k}
                    onClick={() => setOs(k as OSKey)}
                    className={[
                      "rounded-lg border px-3 py-1.5",
                      active
                        ? "border-[var(--c-verdigris)] bg-neutral-900 text-neutral-100"
                        : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-900/70",
                    ].join(" ")}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {/* Inputs */}
            <div className="space-y-4">
              <label className="block text-sm text-neutral-300">
                Node Key
                <input
                  value={nodeKey}
                  onChange={(e) => setNodeKey(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none placeholder:text-neutral-500 focus:border-neutral-700"
                  placeholder="paste from dashboard"
                />
              </label>

              <label className="block text-sm text-neutral-300">
                Friendly name (optional)
                <input
                  value={friendlyName}
                  onChange={(e) => setFriendlyName(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none placeholder:text-neutral-500 focus:border-neutral-700"
                  placeholder="my-gpu-rig"
                />
              </label>

              <label className="block text-sm text-neutral-300">
                Region
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-700"
                >
                  <option value="us-central">US Central</option>
                  <option value="us-east">US East</option>
                  <option value="us-west">US West</option>
                  <option value="eu-west">EU West</option>
                  <option value="eu-central">EU Central</option>
                </select>
              </label>

              <div className="text-xs text-neutral-500">
                Data and model caches are stored at{" "}
                <code className="rounded bg-neutral-950 px-1 py-0.5">{volumePath}</code>.
              </div>
            </div>

            {/* Command block */}
            <div className="md:col-span-2">
              <div className="flex items-center justify-between">
                <div className="text-sm text-neutral-400">Run this in your terminal</div>
                <button
                  onClick={() => copy(dockerCmd)}
                  className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
                >
                  Copy
                </button>
              </div>
              <div className="mt-2 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <pre className="overflow-x-auto text-sm leading-6 text-neutral-200">
{dockerCmd}
                </pre>
              </div>
              <p className="mt-3 text-xs text-neutral-500">
                When the container starts, it checks in with the scheduler, warms relevant model packs, and begins serving jobs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* How payouts work */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">How payouts work</h2>
          <div className="mt-3 grid gap-6 md:grid-cols-3">
            {[
              ["You earn per token", "Every request has a clear record of the tokens you processed. A fixed share of revenue is paid to providers."],
              ["Quality bonuses", "Great uptime and steady performance earn small boosts. Transparency keeps the system fair."],
              ["Weekly cash-out", "Earnings are tallied weekly with signed receipts. Claim on-chain or receive standard payouts, depending on your settings."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl border border-neutral-800 bg-neutral-900 p-5">
                <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>{t}</h3>
                <p className="mt-2 text-neutral-300">{d}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            During early “Sponsored Compute” periods, the network covers user jobs so you can earn from real traffic while customers try GPYou free (within daily caps).
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">FAQ</h2>
          <div className="mt-6 space-y-6 text-neutral-300">
            <div>
              <div className="font-medium">Do I need a static IP or port forwarding?</div>
              <p className="mt-1 text-neutral-400">
                Not typically. The node makes an outbound connection to the scheduler. Most home and office networks work without extra setup.
              </p>
            </div>
            <div>
              <div className="font-medium">Will it monopolize my computer?</div>
              <p className="mt-1 text-neutral-400">
                You decide when to run it. Pause anytime. We recommend dedicating a machine for the best uptime and earnings.
              </p>
            </div>
            <div>
              <div className="font-medium">What about privacy and misuse?</div>
              <p className="mt-1 text-neutral-400">
                Requests are filtered and rate-limited. Providers don’t see user data. Abuse is investigated and repeat offenders are removed.
              </p>
            </div>
            <div>
              <div className="font-medium">How much can I earn?</div>
              <p className="mt-1 text-neutral-400">
                It depends on traffic, your GPU, and uptime. We publish clear rates and your dashboard shows live earnings and history.
              </p>
            </div>
          </div>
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
            <a
              href="/auth/login"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Become a Provider
            </a>
            <a
              href="/docs/providers/quickstart"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Read Quickstart
            </a>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Legal note: follow local laws and our Terms. GPY token mechanics, where applicable, comply with U.S. restrictions.
          </p>
        </div>
      </section>

    </main>
  );
}
