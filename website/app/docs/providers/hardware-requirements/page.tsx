// app/docs/providers/hardware-requirements/page.tsx

import Link from "next/link";

export default function ProvidersHardwareRequirementsPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Header */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Provider hardware requirements
          </h1>
          <p className="mt-3 max-w-3xl text-neutral-300">
            You can contribute a single consumer GPU or a rack of data-center
            cards. Start with a modern NVIDIA GPU, recent drivers, Docker, and a
            fast NVMe SSD for the model cache. Most setups work behind NAT with
            no inbound ports.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs/providers/quickstart"
              className="rounded-xl border border-neutral-800 px-5 py-3 text-sm hover:bg-neutral-900/40"
            >
              Go to Quickstart
            </Link>
            <Link
              href="/docs/providers/install"
              className="rounded-xl bg-[var(--c-copper)] px-5 py-3 text-sm font-medium text-neutral-900 hover:brightness-95"
            >
              Install &amp; run
            </Link>
          </div>
        </div>
      </section>

      {/* Tier matrix */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Recommended tiers
          </h2>
          <p className="mt-2 text-sm text-neutral-300">
            The scheduler assigns jobs by model tier and your node’s capacity. These
            guidelines help you size VRAM, RAM, and storage. Quantization and page-cache
            techniques can lower VRAM needs; more VRAM still improves throughput.
          </p>

          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {/* Nano */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                Tier
              </div>
              <div className="text-lg font-semibold">Nano</div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">GPU:</span> RTX 3060/4060/4060 Ti+</li>
                <li><span className="font-medium">VRAM:</span> 16–24 GB (min 12 GB)</li>
                <li><span className="font-medium">System RAM:</span> 16–32 GB</li>
                <li><span className="font-medium">Disk (NVMe):</span> 250–500 GB</li>
                <li><span className="font-medium">Use:</span> small chat/coder, tools, embeddings</li>
              </ul>
            </div>

            {/* Small */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                Tier
              </div>
              <div className="text-lg font-semibold">Small</div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">GPU:</span> RTX 4070/4080/4090, L4</li>
                <li><span className="font-medium">VRAM:</span> 24–48 GB</li>
                <li><span className="font-medium">System RAM:</span> 32–64 GB</li>
                <li><span className="font-medium">Disk (NVMe):</span> 1 TB</li>
                <li><span className="font-medium">Use:</span> mainstream chat/coder, light VLM</li>
              </ul>
            </div>

            {/* Large */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                Tier
              </div>
              <div className="text-lg font-semibold">Large</div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">GPU:</span> A6000 (48 GB), L40S, A100 80G</li>
                <li><span className="font-medium">VRAM:</span> 48–80 GB</li>
                <li><span className="font-medium">System RAM:</span> 64–128 GB</li>
                <li><span className="font-medium">Disk (NVMe):</span> 2 TB+</li>
                <li><span className="font-medium">Use:</span> big chat/coder, VLMs, longer contexts</li>
              </ul>
            </div>

            {/* XL / Multi-GPU */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                Tier
              </div>
              <div className="text-lg font-semibold">XL / Multi-GPU</div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li><span className="font-medium">GPU:</span> H100/H200, multi-L40S/A100</li>
                <li><span className="font-medium">VRAM:</span> 80–160 GB (per node)</li>
                <li><span className="font-medium">System RAM:</span> 128–256 GB</li>
                <li><span className="font-medium">Disk (NVMe):</span> 4 TB+</li>
                <li><span className="font-medium">Use:</span> large contexts, enterprise workloads</li>
              </ul>
            </div>
          </div>

          <p className="mt-4 text-xs text-neutral-500">
            Tip: bigger VRAM improves token throughput and reduces paging. Lower-VRAM
            cards can still participate when jobs fit or with quantized weights.
          </p>
        </div>
      </section>

      {/* Minimums & nice-to-haves */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 md:col-span-2">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Minimums
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>
                <span className="font-medium">GPU:</span> NVIDIA with compute capability
                7.5+ (Turing/ Ampere/ Ada or newer). Enable persistence mode if available.
              </li>
              <li>
                <span className="font-medium">Drivers &amp; CUDA:</span> Recent NVIDIA
                driver compatible with CUDA 12.x. Install NVIDIA Container Toolkit.
              </li>
              <li>
                <span className="font-medium">OS:</span> Linux (Ubuntu 22.04+ recommended).
                Windows works via WSL2 or Docker Desktop.
              </li>
              <li>
                <span className="font-medium">Docker:</span> 24.x+ and{" "}
                <span className="font-mono">--gpus all</span> support.
              </li>
              <li>
                <span className="font-medium">Storage:</span> NVMe SSD with at least
                250 GB free for model cache; XFS or ext4 recommended.
              </li>
              <li>
                <span className="font-medium">Network:</span> Stable broadband. Ethernet
                preferred; Wi-Fi 6/6E OK. Outbound HTTPS/WebSocket only; no static IP
                or port forwards required in typical setups.
              </li>
              <li>
                <span className="font-medium">Power &amp; cooling:</span> Adequate PSU
                (750–1000 W for high-end/ multi-GPU) and airflow. Keep temps &lt; 85 °C
                under sustained load.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Nice-to-haves
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              <li>1–2 TB Gen4 NVMe for faster model swaps</li>
              <li>64 GB+ system RAM to reduce host-side swapping</li>
              <li>Dedicated compute box (avoid desktop usage contention)</li>
              <li>UPS for graceful shutdowns during outages</li>
              <li>Hardwire Ethernet; avoid ISP “smart QoS” throttling</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Model cache sizing */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Model cache sizing
          </h2>
          <p className="mt-2 text-neutral-300">
            The node keeps a local cache of frequently requested models and weights.
            Allocate enough NVMe so the hottest few models never evict during peak.
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Nano</div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li>Cache budget: 200–400 GB</li>
                <li>Mix: 2–4 small LLMs / embed models</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Small</div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li>Cache budget: 0.8–1.5 TB</li>
                <li>Mix: 2–3 medium LLMs + VLM</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Large / XL</div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                <li>Cache budget: 2–4 TB+</li>
                <li>Mix: large LLMs, long-context, multiple variants</li>
              </ul>
            </div>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Exact footprints vary by model family, quantization, and tokenizer/kv formats.
            Use fast NVMe; avoid HDDs.
          </p>
        </div>
      </section>

      {/* Network & reliability */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Network guidelines
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Outbound HTTPS + WebSocket; keep connections stable</li>
              <li>Prefer wired Ethernet; avoid congested shared Wi-Fi</li>
              <li>Disable ISP “security” features that inject TLS proxies</li>
              <li>Time sync via NTP/chrony to keep receipts monotonic</li>
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              Typical home NAT works without port forwarding. Corporate egress
              filters must allow long-lived WebSockets.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Reliability &amp; QoS
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Uptime target: 95%+ during assigned windows</li>
              <li>Graceful drain before OS updates or reboots</li>
              <li>Keep GPU temps/fans under control to avoid throttling</li>
              <li>Reserve headroom (10–20%) to handle bursts</li>
            </ul>
            <p className="mt-3 text-sm text-neutral-400">
              QoS influences earnings slightly. See{" "}
              <Link className="underline" href="/docs/providers/reputation-quality">
                Reputation &amp; quality
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Verify your setup */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
            Verify your setup (Linux)
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Drivers &amp; CUDA</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`nvidia-smi
nvidia-smi -q | grep -i 'cuda version'
modinfo nvidia | head -n5`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Docker + GPU runtime</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`docker --version
docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            If the container command prints your GPU and driver versions, the
            NVIDIA Container Toolkit is working.
          </p>
        </div>
      </section>

      {/* Roadmap callouts */}
      <section className="px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Multi-GPU
            </h3>
            <p className="mt-2 text-neutral-300">
              Multi-GPU/tensor-parallel execution will prioritize identical cards
              connected by high-bandwidth interconnects. Single-GPU is the default
              and most broadly supported configuration.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              MIG &amp; partitioning
            </h3>
            <p className="mt-2 text-neutral-300">
              On A100/H100-class hardware, MIG can carve the GPU into multiple
              independent instances for better utilization on small jobs.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold" style={{ color: "var(--c-verdigris)" }}>
              Storage warm-up
            </h3>
            <p className="mt-2 text-neutral-300">
              The agent prefetches hot models based on regional demand to keep
              your cache warm and reduce cold-start latency.
            </p>
          </div>
        </div>
      </section>

      {/* Next steps */}
      <section className="px-6 pb-24">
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
                One-line Docker commands by OS and driver/toolkit checklist.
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
                How signed receipts become weekly GPY claims.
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
                Fix common issues: drivers, CUDA, Docker, connectivity, cache.
              </p>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
