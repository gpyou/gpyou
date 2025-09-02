// ===== File: app/docs/providers/install/page.tsx
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

type OSKey = "linux" | "wsl" | "windows-docker";

export default function ProvidersInstallPage() {
  // ----- Interactive state -----
  const [os, setOs] = useState<OSKey>("linux");
  const [region, setRegion] = useState("us-central");
  const [nodeKey, setNodeKey] = useState("gpynode_xxxxxxxxxxxxxxxxx");
  const [nodeName, setNodeName] = useState("gpy-provider-1");

  // Named volume works cross-platform; still show a hint path for users.
  const cacheVolume = "gpy_cache";
  const cachePathHint = useMemo(() => {
    if (os === "linux") return "/var/lib/gpyou/cache";
    if (os === "wsl") return "/var/lib/gpyou/cache";
    return "C:\\ProgramData\\Docker\\volumes\\gpy_cache\\_data";
  }, [os]);

  const image = "ghcr.io/gpyou/provider:latest";

  // Builder matches our canonical TL;DR flags & env names.
  const dockerCmd = useMemo(() => {
    return [
      "docker run --pull=always -d \\",
      "  --name gpy-provider \\",
      "  --restart=unless-stopped \\",
      "  --gpus all \\",
      `  -e GPYOU_NODE_KEY="${nodeKey}" \\`,
      `  -e GPYOU_REGION="${region}" \\`,
      `  -e GPYOU_NODE_NAME="${nodeName}" \\`,
      `  -v ${cacheVolume}:/var/lib/gpyou/cache \\`,
      `  ${image}`,
    ].join("\n");
  }, [nodeKey, nodeName, region]);

  const verifyCmd =
    'docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi';

  const linuxInstall = `# 1) Install Docker Engine (Ubuntu example)
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker

# 2) Install NVIDIA drivers + container toolkit (if needed)
distribution=$(. /etc/os-release;echo $ID$VERSION_ID)
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
curl -fsSL https://nvidia.github.io/libnvidia-container/$distribution/libnvidia-container.list | \
  sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
sudo apt update && sudo apt install -y nvidia-container-toolkit
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker

# 3) Verify GPU visible in containers
${verifyCmd}`;

  const wslInstall = `# 1) Enable WSL2 and install Ubuntu (Microsoft Store)
# 2) Install NVIDIA Windows driver (supports CUDA on WSL) and reboot
# 3) Install Docker Desktop, enable WSL2 engine + Ubuntu integration and GPU support
# 4) Inside Ubuntu (WSL), verify:
${verifyCmd}`;

  const windowsDockerInstall = `# 1) Install NVIDIA Windows driver (latest)
# 2) Install Docker Desktop for Windows; enable WSL2 engine and GPU support
# 3) Verify from PowerShell or cmd:
${verifyCmd}`;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      alert("Copied!");
    } catch {
      alert("Press Ctrl/Cmd+C to copy.");
    }
  }

  return (
    <main>
      {/* Header */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Install &amp; run (Provider)
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Get your node online in minutes. You’ll install Docker and the NVIDIA
            Container Toolkit, then run a single container with your{" "}
            <span className="font-medium">Node Key</span> to connect to the GPYou scheduler.
            Typical setups require <span className="font-medium">no inbound ports</span> or static IP.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs/providers/hardware-requirements"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Hardware requirements
            </Link>
            <Link
              href="/providers/earnings-calculator"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Earnings calculator
            </Link>
            <Link
              href="/auth/login"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Get your Node Key
            </Link>
          </div>
        </div>
      </section>

      {/* OS picker */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-neutral-400">Choose your OS:</span>
            {([
              ["linux", "Linux"],
              ["wsl", "Windows (WSL2)"],
              ["windows-docker", "Windows (Docker)"],
            ] as const).map(([k, label]) => {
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
      </section>

      {/* TL;DR one-liner */}
      <section className="px-6 pt-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            TL;DR — one-line run
          </h2>
          <p className="mt-2 text-sm text-neutral-300">
            Replace <span className="font-mono">gpynode_…</span> with your Node Key. This
            assumes Docker + NVIDIA runtime are installed (see OS sections below).
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`docker run --pull=always -d \\
  --name gpy-provider \\
  --restart=unless-stopped \\
  --gpus all \\
  -e GPYOU_NODE_KEY="gpynode_xxxxxxxxxxxxxxxxx" \\
  -e GPYOU_REGION="us-central" \\
  -v gpy_cache:/var/lib/gpyou/cache \\
  ghcr.io/gpyou/provider:latest`}</pre>
          <div className="mt-3 grid gap-3 md:grid-cols-3 text-sm">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">Check logs</div>
              <pre className="mt-1 overflow-x-auto text-neutral-200">{`docker logs -f gpy-provider`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">Update image</div>
              <pre className="mt-1 overflow-x-auto text-neutral-200">{`docker pull ghcr.io/gpyou/provider:latest
docker stop gpy-provider && docker rm gpy-provider
# then re-run the one-liner`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-neutral-400">Stop / remove</div>
              <pre className="mt-1 overflow-x-auto text-neutral-200">{`docker stop gpy-provider && docker rm gpy-provider
# optional: remove cache volume
docker volume rm gpy_cache`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Your Node Key is a secret. Don’t paste it in screenshots or public issues.
          </p>
        </div>
      </section>

      {/* Step 1: Install (per-OS) */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">1) Install Docker &amp; GPU support</h2>
            <p className="mt-2 text-neutral-300">
              Follow the steps for your platform, then verify the GPU is visible inside containers.
            </p>

            <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm text-neutral-400">
                  {os === "linux" && "Linux setup script (Ubuntu example)"}
                  {os === "wsl" && "Windows (WSL2) checklist"}
                  {os === "windows-docker" && "Windows (Docker Desktop) checklist"}
                </div>
                <button
                  onClick={() =>
                    copy(os === "linux" ? linuxInstall : os === "wsl" ? wslInstall : windowsDockerInstall)
                  }
                  className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
                >
                  Copy
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">
{os === "linux" ? linuxInstall : os === "wsl" ? wslInstall : windowsDockerInstall}
              </pre>
            </div>

            <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm text-neutral-400">Verify GPU access</div>
                <button
                  onClick={() => copy(verifyCmd)}
                  className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
                >
                  Copy
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">
{verifyCmd}
              </pre>
              <p className="mt-2 text-xs text-neutral-500">
                You should see your GPU listed by <code className="rounded bg-neutral-900 px-1 py-0.5">nvidia-smi</code>.
              </p>
            </div>
          </div>

          {/* Step 2: Command builder */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">2) Run the GPYou node</h2>
            <p className="mt-2 text-neutral-300">
              Paste your Node Key, choose a name and region, then run the command.
            </p>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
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
                Node name
                <input
                  value={nodeName}
                  onChange={(e) => setNodeName(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm outline-none placeholder:text-neutral-500 focus:border-neutral-700"
                  placeholder="gpy-provider-1"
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
                Cache volume: <code className="rounded bg-neutral-950 px-1 py-0.5">{cacheVolume}</code>{" "}
                → <code className="rounded bg-neutral-950 px-1 py-0.5">{cachePathHint}</code>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm text-neutral-400">Run this command</div>
                <button
                  onClick={() => copy(dockerCmd)}
                  className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
                >
                  Copy
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">
{dockerCmd}
              </pre>
              <p className="mt-2 text-xs text-neutral-500">
                The node checks in with the scheduler, warms model packs, and starts serving jobs automatically.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Windows notes (WSL2 path) */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Windows 11 (WSL2)
            </h2>
            <ol className="mt-3 list-decimal space-y-4 pl-5 text-neutral-300">
              <li>
                Install the latest NVIDIA Windows driver (with WSL support) and reboot.
              </li>
              <li>
                Enable WSL2 and install Ubuntu.
                <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`wsl --install -d Ubuntu
# open Ubuntu and create your user, then:
sudo apt update && sudo apt -y upgrade`}</pre>
              </li>
              <li>
                Install Docker Desktop; enable the WSL2 engine and integration for Ubuntu.
                Also enable GPU support.
              </li>
              <li>
                Test GPU from WSL:
                <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`# inside Ubuntu (WSL):
nvidia-smi

# through Docker Desktop engine:
${verifyCmd}`}</pre>
              </li>
              <li>
                Run the provider container (in WSL Ubuntu).
                <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`docker run --pull=always -d \\
  --name gpy-provider \\
  --restart=unless-stopped \\
  --gpus all \\
  -e GPYOU_NODE_KEY="gpynode_xxxxxxxxxxxxxxxxx" \\
  -e GPYOU_REGION="us-central" \\
  -v gpy_cache:/var/lib/gpyou/cache \\
  ${image}`}</pre>
              </li>
            </ol>
            <p className="mt-3 text-sm text-neutral-400">
              If the GPU isn’t visible in WSL, confirm the Windows driver version supports
              WSL and that Docker Desktop’s WSL integration plus GPU support are enabled.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Notes for Windows
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>Keep your laptop plugged in; disable sleep while serving jobs.</li>
              <li>Ethernet is preferred; Wi-Fi 6/6E works if stable.</li>
              <li>Avoid antivirus rules that block long-lived WebSockets.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* macOS caveat */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            macOS (Apple Silicon)
          </h2>
          <p className="mt-2 text-neutral-300">
            Apple Silicon lacks NVIDIA GPUs, so provider mode isn’t supported on macOS.
            You can still use macOS to call the API as a customer or to monitor your nodes.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <Link href="/playground" className="rounded-xl border border-neutral-800 px-4 py-2 hover:bg-neutral-900/40">
              Try the API
            </Link>
            <Link href="/docs/providers/overview" className="rounded-xl border border-neutral-800 px-4 py-2 hover:bg-neutral-900/40">
              Provider overview
            </Link>
          </div>
        </div>
      </section>

      {/* Networking & local metrics */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Networking
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Outbound HTTPS + WebSocket only; no inbound ports in typical NAT.</li>
              <li>Prefer wired Ethernet; keep packet loss &lt; 0.5%.</li>
              <li>Time sync via NTP/chrony to keep receipts monotonic.</li>
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              Corporate firewalls must allow long-lived WebSockets to the scheduler.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Local health &amp; metrics
            </h2>
            <p className="mt-2 text-neutral-300">
              The container exposes a local status endpoint (read-only) and structured logs.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`# Tail logs
docker logs -f gpy-provider

# Probe local health (inside the container)
docker exec gpy-provider curl -s localhost:8080/health

# Optional: export Prometheus metrics (if enabled in image)
# docker run … -p 127.0.0.1:9090:9090`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              Endpoints and ports may change; see release notes in the dashboard.
            </p>
          </div>
        </div>
      </section>

      {/* Verify, Troubleshooting, Next steps */}
      <section className="px-6 pb-16">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Verify it’s online</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Open your <span className="font-medium">Dashboard</span> to see node status and earnings.</li>
              <li>Run <code className="rounded bg-neutral-950 px-1 py-0.5">docker ps</code> to confirm the container is running.</li>
              <li>Check logs: <code className="rounded bg-neutral-950 px-1 py-0.5">docker logs -f gpy-provider</code>.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold">Troubleshooting</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>
                <span className="font-medium">“no CUDA-capable device”</span>: update NVIDIA drivers and confirm{" "}
                <code className="rounded bg-neutral-950 px-1 py-0.5">nvidia-smi</code> works on the host.
              </li>
              <li>
                <span className="font-medium">Docker can’t see GPU</span>: ensure the{" "}
                <span className="font-medium">NVIDIA Container Toolkit</span> is installed and Docker was restarted.
              </li>
              <li>
                <span className="font-medium">Model downloads slow</span>: first run may take time; future runs use the cache at{" "}
                <code className="rounded bg-neutral-950 px-1 py-0.5">{cachePathHint}</code>.
              </li>
              <li>
                <span className="font-medium">Firewall issues</span>: outbound HTTPS must be allowed; no inbound ports needed.
              </li>
            </ul>
          </div>
        </div>

        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 mt-6">
          <div className="grid gap-6 md:grid-cols-3">
            <Link
              href="/docs/providers/payouts"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Payouts
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                How signed receipts become weekly on-chain claims.
              </p>
            </Link>

            <Link
              href="/docs/providers/reputation-quality"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Reputation &amp; quality
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Uptime, error rate, latency bands, and QoS multipliers.
              </p>
            </Link>

            <Link
              href="/docs/providers/troubleshooting"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Troubleshooting
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Fix drivers, CUDA, Docker, connectivity, and cache issues.
              </p>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
