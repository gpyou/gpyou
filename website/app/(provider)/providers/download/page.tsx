// ===== File: app/providers/download/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function ProvidersDownloadPage() {
  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      <Breadcrumbs baseHref="/providers" baseLabel="Providers" />

      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Download & install the Provider agent</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">
            Choose Docker for the fastest setup. Advanced users can use the manual install to run from source or
            system packages.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">Docker (recommended)</h2>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-neutral-300">
                <li>Install Docker and NVIDIA Container Toolkit.</li>
                <li>Create an <code className="rounded bg-neutral-800 px-1 py-0.5">.env</code> with your keys.</li>
                <li>Start the agent with Compose.</li>
              </ol>
              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`# .env (example)
PROVIDER_NAME=your-rig-01
GPYOU_PROJECT_KEY=pk_live_xxx
REGION=us-east
`}</pre>
              </div>
              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`# docker-compose.yml (example)
services:
  gpy-provider:
    image: gpynet/provider:latest
    env_file: .env
    restart: unless-stopped
    deploy:
      resources:
        reservations:
          devices:
            - capabilities: [gpu]
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    runtime: nvidia
`}</pre>
              </div>
              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`docker compose up -d`}</pre>
              </div>
              <p className="mt-3 text-xs text-neutral-500">
                The container auto‑updates on restart. See <Link className="underline underline-offset-4" href="/docs/providers/install">full install docs</Link> for
                advanced flags (model cache path, pinned models, and logs).
              </p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold text-neutral-200">Manual install</h2>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-neutral-300">
                <li>Install NVIDIA drivers and CUDA runtime.</li>
                <li>Install system dependencies: <code className="rounded bg-neutral-800 px-1 py-0.5">git</code>, <code className="rounded bg-neutral-800 px-1 py-0.5">curl</code>.</li>
                <li>Fetch the agent and run the setup script.</li>
              </ol>
              <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`git clone https://gpynet.com/provider.git
cd provider
./scripts/setup.sh
`}</pre>
              </div>
              <p className="mt-3 text-xs text-neutral-500">
                The manual path is ideal for power users who pin model caches on local NVMe and want full control of
                service lifecycle.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Verify installation</h2>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-neutral-300">
              <li>Open <Link className="underline underline-offset-4" href="/status">Status</Link> and confirm your region shows healthy.</li>
              <li>Run the agent self‑test to validate GPU visibility and throughput.</li>
            </ol>
            <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs">
              <pre className="whitespace-pre-wrap leading-relaxed text-neutral-200">{`gpy-provider self-test --report`}</pre>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/providers/join" className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-800">Back to Join</Link>
            <Link href="/providers/faq" className="rounded-xl border border-neutral-800 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-900">Read FAQ</Link>
          </div>
        </div>
      </section>

      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">
          <p>
            Coming soon: pre‑built packages for Debian/Ubuntu and a one‑liner install script with signature verification.
          </p>
        </div>
      </section>
    </main>
  );
}