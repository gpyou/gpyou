// app/docs/providers/troubleshooting/page.tsx

import Link from "next/link";

export default function ProvidersTroubleshootingPage() {
  return (
    <main>
      {/* Header */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Troubleshooting (Providers)
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            Fix the most common setup and runtime issues: drivers/CUDA, Docker GPU
            access, connectivity, model cache, performance, and payout-visible errors.
            If you’re new, skim{" "}
            <Link className="underline" href="/docs/providers/install">
              Install &amp; run
            </Link>{" "}
            and{" "}
            <Link className="underline" href="/docs/providers/hardware-requirements">
              Hardware requirements
            </Link>{" "}
            first.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs/providers/quickstart"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Quickstart
            </Link>
            <Link
              href="/docs/providers/reputation-quality"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Reputation &amp; QoS
            </Link>
            <Link
              href="/docs/providers/payouts"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Payouts
            </Link>
          </div>
        </div>
      </section>

      {/* Quick triage */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Quick triage
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[
              ["Node won’t see GPU", "Driver/NVIDIA toolkit missing or version mismatch.", "Run GPU checks below; ensure Docker can run CUDA container."],
              ["Docker can’t access GPU", "NVIDIA Container Toolkit not installed or not configured for Docker.", "Install/configure toolkit; run CUDA base image sanity test."],
              ["Keeps disconnecting", "Unstable network or TLS/WS proxy in the middle.", "Use wired Ethernet; disable ISP ‘security’ proxies; allow long-lived WebSockets."],
              ["Slow / high latency", "Thermal throttling, paging (low VRAM), Wi-Fi jitter.", "Improve cooling, keep 10–20% VRAM headroom, prefer Ethernet."],
              ["Large model won’t start", "Insufficient VRAM or cache not warm.", "Use smaller tier/quant; increase VRAM; prefetch warm models."],
              ["‘Invalid Node Key’", "Key copied wrong or bound to another account.", "Re-copy from dashboard; rotate if leaked; restart container."],
            ].map(([title, cause, fix]) => (
              <div key={title as string} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm font-medium">{title as string}</div>
                <div className="mt-1 text-sm text-neutral-300">{cause as string}</div>
                <div className="mt-2 text-xs text-neutral-400">{fix as string}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Health & logs */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Check health &amp; logs
            </h2>
            <p className="mt-2 text-neutral-300">
              Use these commands to verify the container is healthy and connected.
              Paths/commands may evolve with releases.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`# Follow logs
docker logs -f gpy-provider

# Local health probe (inside container)
docker exec gpy-provider curl -s localhost:8080/health | jq .

# Recent receipt summaries (may vary by image)
docker exec gpy-provider sh -lc 'tail -n 50 /var/lib/gpyou/state/receipts.jsonl'`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              If health is degrading, consider a graceful drain before maintenance:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`docker exec gpy-provider gpyctl drain enable
docker exec gpy-provider gpyctl drain status
docker exec gpy-provider gpyctl drain disable`}</pre>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Support bundle (optional)
            </h3>
            <p className="mt-2 text-sm text-neutral-300">
              Generate a redacted diagnostic zip to attach to tickets.
            </p>
            <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`docker exec gpy-provider gpyctl diag bundle /tmp/gpy-diag.zip
docker cp gpy-provider:/tmp/gpy-diag.zip ./gpy-diag.zip`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              The bundle excludes secrets; still review before sharing.
            </p>
          </div>
        </div>
      </section>

      {/* GPU & Drivers */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 md:col-span-2">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              GPU &amp; drivers (Linux)
            </h2>
            <ol className="mt-3 list-decimal space-y-3 pl-5 text-neutral-300">
              <li>
                Verify driver is loaded and GPU is visible.
                <pre className="mt-2 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`nvidia-smi
nvidia-smi -q | grep -i 'cuda version'`}</pre>
              </li>
              <li>
                Verify Docker can see the GPU through a CUDA base image.
                <pre className="mt-2 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi`}</pre>
              </li>
              <li>
                If the container test fails, (re)install NVIDIA Container Toolkit and configure runtime.
                <pre className="mt-2 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`sudo apt-get install -y nvidia-container-toolkit
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker`}</pre>
              </li>
            </ol>
            <p className="mt-3 text-sm text-neutral-400">
              Use production drivers (not beta). After major upgrades, re-run the CUDA
              container test. For Windows/WSL guidance, see below.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Common GPU issues
            </h3>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li><span className="font-medium">NVIDIA driver mismatch:</span> reinstall driver matching CUDA 12.x.</li>
              <li><span className="font-medium">Secure Boot blocks module:</span> enroll MOK or disable Secure Boot.</li>
              <li><span className="font-medium">ECC errors (datacenter SKUs):</span> check logs; consider RMA if persistent.</li>
              <li><span className="font-medium">Thermal throttling:</span> improve airflow; keep temps &lt; 85 °C.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Docker & Runtime */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Docker &amp; runtime checks
            </h2>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`docker --version
docker info | grep -i 'Runtimes\\|nvidia'
docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi
docker logs -f gpy-provider`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              If <span className="font-mono">nvidia</span> is not listed in Docker runtimes,
              the toolkit isn’t configured for Docker yet.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Restart cleanly / update image
            </h2>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`docker pull ghcr.io/gpyou/provider:latest
docker stop gpy-provider && docker rm gpy-provider
# re-run your one-liner (with GPYOU_NODE_KEY & region)`}</pre>
          </div>
        </div>
      </section>

      {/* Connectivity */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Connectivity &amp; clock
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Prefer wired Ethernet; avoid congested Wi-Fi. Packet loss &lt; 0.5%.</li>
              <li>Allow long-lived WebSockets and outbound TLS.</li>
              <li>Disable ISP “security” features that proxy TLS (can break cert pinning).</li>
              <li>Sync time via NTP/chrony; clock drift breaks receipt ordering.</li>
            </ul>
            <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`# NTP (Ubuntu)
sudo apt-get install -y chrony
timedatectl status
chronyc tracking`}</pre>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Proxy / firewall notes
            </h3>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Allow outbound TCP to scheduler/gateway endpoints.</li>
              <li>No inbound ports required in typical home NAT.</li>
              <li>Corporate TLS MITM proxies can cause disconnects.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Model cache & performance */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Model cache issues
            </h2>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Use fast NVMe; avoid HDDs for cache volume.</li>
              <li>Provision enough space so hot models aren’t evicted.</li>
              <li>Let the agent prefetch; avoid manual cache wipes.</li>
              <li>If corrupted, stop container, remove cache volume, re-run.</li>
            </ul>
            <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`# Clear cache (optional; will re-download hot models)
docker stop gpy-provider && docker rm gpy-provider
docker volume rm gpy_cache
# re-run one-liner`}</pre>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Performance tips
            </h2>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Keep 10–20% VRAM headroom to minimize paging.</li>
              <li>Watch thermals with <span className="font-mono">nvidia-smi</span>; dust/airflow matter.</li>
              <li>Prefer Ethernet; reduce bufferbloat (enable SQM on router).</li>
              <li>Match model tier to your GPU class (see{" "}
                <Link className="underline" href="/docs/providers/hardware-requirements">
                  Hardware
                </Link>
                ).</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Windows / WSL2 */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Windows 11 + WSL2 notes
            </h2>
            <ol className="mt-3 list-decimal space-y-3 pl-5 text-neutral-300">
              <li>Install latest NVIDIA Windows driver with WSL support; reboot.</li>
              <li>Enable WSL2 and install Ubuntu; keep it updated.</li>
              <li>Install Docker Desktop → enable WSL integration and GPU support.</li>
              <li>Run CUDA container test inside the WSL Ubuntu shell.</li>
            </ol>
            <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-sm leading-6 text-neutral-200">{`# in WSL (Ubuntu)
nvidia-smi
docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              If GPU isn’t visible in WSL, confirm Docker Desktop’s WSL integration and
              GPU support toggles are enabled.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Laptops &amp; sleep
            </h2>
            <ul className="mt-3 list-disc pl-5 text-sm text-neutral-300">
              <li>Keep plugged in; disable sleep while serving jobs.</li>
              <li>Thermal limits are tighter; watch throttling.</li>
              <li>Prefer wired Ethernet or strong Wi-Fi 6/6E.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Common error messages */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Common error messages &amp; fixes
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“no CUDA-capable device is detected”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Driver not loaded or wrong; reinstall production driver.</li>
                <li>NVIDIA Container Toolkit missing; install &amp; configure.</li>
                <li>Secure Boot blocking kernel module; enroll MOK/disable.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“could not select device / unknown runtime: nvidia”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Toolkit not wired to Docker; run <span className="font-mono">nvidia-ctk runtime configure</span>.</li>
                <li>Restart Docker; re-run CUDA container test.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“invalid node key”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Re-copy from dashboard; avoid whitespace/newlines.</li>
                <li>Key may be rotated or bound; issue a new one.</li>
                <li>Restart container with correct <span className="font-mono">GPYOU_NODE_KEY</span>.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“out of memory / OOM killed”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Model too large for VRAM; serve a smaller tier/quant.</li>
                <li>Reduce parallel jobs; keep VRAM headroom.</li>
                <li>Host RAM swap thrashing; add RAM or lower concurrency.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“connection closed / ping timeout”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Flaky network or proxy killing idle WebSockets.</li>
                <li>Prefer Ethernet; allow WebSocket keep-alives.</li>
                <li>Disable “HTTPS inspection” in security appliances.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">“receipt timestamp out of order”</div>
              <ul className="mt-2 list-disc pl-5 text-sm text-neutral-300">
                <li>Clock drift; enable NTP/chrony and recheck.</li>
                <li>VM/dual-boot time skew; standardize to UTC.</li>
              </ul>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Still stuck? Attach logs and your diagnostic bundle to a ticket via the dashboard.
          </p>
        </div>
      </section>

      {/* When to escalate */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              When to contact support
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>CUDA container test fails even after reinstalling toolkit.</li>
              <li>Repeated quarantines with no clear metric violations.</li>
              <li>Crash loops on startup with current image.</li>
              <li>Receipts present, but no Merkle leaf for your address.</li>
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              Include OS, GPU model/VRAM, driver version, Docker version, Node Key (redacted),
              and steps you’ve already tried.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Issue template
            </h3>
            <pre className="mt-3 overflow-x-auto rounded border border-neutral-800 bg-neutral-950 p-3 text-xs leading-6 text-neutral-200">{`OS:
GPU:
VRAM:
Driver:
Docker:
Node Key: gpynode_***redacted***
Region:
What happened:
What you tried:
Logs excerpt:`}</pre>
          </div>
        </div>
      </section>

      {/* Next steps */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <div className="grid gap-6 md:grid-cols-3">
            <Link
              href="/docs/providers/install"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Install &amp; run
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Re-check driver, toolkit, and CUDA sanity tests.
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
                Understand how uptime/latency influence payouts slightly.
              </p>
            </Link>
            <Link
              href="/docs/providers/payouts"
              className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 transition hover:bg-neutral-900/60"
            >
              <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
                Payouts
              </h3>
              <p className="mt-2 text-sm text-neutral-300">
                Verify receipts and claim weekly with a proof.
              </p>
            </Link>
          </div>
        </div>
      </section>

      <div className="pb-24" />
    </main>
  );
}
