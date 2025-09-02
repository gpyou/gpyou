import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { findModel, REGIONS } from "../_data";

type Params = { params: { modelSlug: string } };

export default function ModelDetailsPage({ params }: Params) {
  const m = findModel(params.modelSlug);
  if (!m) {
    return (
      <main className="min-h-screen bg-neutral-950 text-neutral-100">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h1 className="text-2xl font-semibold">Model not found</h1>
          <p className="mt-2 text-neutral-300">Check the URL or return to the <Link href="/models" className="text-cyan-300 hover:text-cyan-200">catalog</Link>.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="sticky top-0 z-40 backdrop-blur supports-[backdrop-filter]:bg-neutral-950/70 bg-neutral-950/90 border-b border-neutral-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-semibold tracking-tight">GPYou Network</Link>
          <nav className="hidden gap-6 text-sm md:flex">
            <Link href="/playground" className="text-neutral-300 hover:text-white">Playground</Link>
            <Link href="/pricing" className="text-neutral-300 hover:text-white">Pricing</Link>
            <Link href="/docs" className="text-neutral-300 hover:text-white">Docs</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <Breadcrumbs
          items={[
            { href: "/", label: "Home" },
            { href: "/models", label: "Models" },
            { href: `/models/${m.slug}`, label: m.displayName },
          ]}
        />

        <section className="mt-4 grid gap-6 md:grid-cols-3">
          <div className="md:col-span-2">
            <h1 className="text-2xl font-semibold tracking-tight">{m.displayName}</h1>
            <p className="mt-2 text-sm text-neutral-400">{m.repo}</p>
            <p className="mt-4 text-neutral-300">{m.description}</p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
                <div className="text-neutral-400">License</div>
                <div className="mt-1">{m.license}</div>
              </div>
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
                <div className="text-neutral-400">Parameters</div>
                <div className="mt-1">{m.paramsLabel ?? (m.paramsB ? `${m.paramsB}B` : "—")}</div>
              </div>
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
                <div className="text-neutral-400">Context</div>
                <div className="mt-1">{m.contextTokens ? `${Intl.NumberFormat().format(m.contextTokens)} tokens` : "—"}</div>
              </div>
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
                <div className="text-neutral-400">VRAM (est.)</div>
                <div className="mt-1">{m.suggestedVRAMGB ? `${m.suggestedVRAMGB} GB` : "—"}</div>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">
                Use with our OpenAI-compatible API:
              </div>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed">
                <code>{`curl https://api.gpynet.com/v1/chat/completions \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${m.repo}",
    "messages": [
      {"role":"system","content":"You are a concise assistant."},
      {"role":"user","content":"In two bullets, why choose GPYou?"}
    ],
    "stream": true
  }'`}</code>
              </pre>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed">
                <code>{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "https://api.gpynet.com/v1", apiKey: process.env.GPYOU_API_KEY });

const res = await client.chat.completions.create({
  model: "${m.repo}",
  messages: [{ role: "user", content: "Hello from GPYou!" }],
  stream: true
});`}</code>
              </pre>
              <p className="mt-2 text-xs text-neutral-400">
                For deterministic runs, set temperature&nbsp;0 and provide a seed. Tool calling is supported when the upstream model supports it.
              </p>
            </div>
          </div>

          <aside className="md:col-span-1">
            <div className="rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Regions &amp; Cache</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {m.regions.map((r) => (
                  <span
                    key={r}
                    className={`rounded px-2 py-1 text-xs ${
                      m.cacheWarm.includes(r)
                        ? "bg-amber-600/20 text-amber-300"
                        : "bg-neutral-800 text-neutral-300"
                    }`}
                    title={m.cacheWarm.includes(r) ? "Warm cache" : "Cold cache"}
                  >
                    {REGIONS[r]}
                  </span>
                ))}
              </div>

              {m.packIds?.length ? (
                <div className="mt-4 text-sm">
                  <div className="text-neutral-400">Included in Packs</div>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {m.packIds.map((id) => (
                      <li key={id}>
                        <Link href={`/models/packs/${encodeURIComponent(id)}`} className="text-cyan-300 hover:text-cyan-200">
                          {id}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-6">
                <Link href="/playground" className="inline-flex items-center rounded-xl bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500">
                  Open in Playground
                </Link>
              </div>

              <div className="mt-6 text-xs text-neutral-400">
                Hugging Face:{" "}
                <a className="text-cyan-300 hover:text-cyan-200" href={`https://huggingface.co/${m.repo}`}>
                  {m.repo}
                </a>
              </div>
            </div>
          </aside>
        </section>
      </div>
    </main>
  );
}
