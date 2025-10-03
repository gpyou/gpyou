import Link from "next/link";

export default function ApiIndexPage() {
  const hero = {
    title: "API Reference",
    kicker: "OpenAI-compatible • REST & SSE",
    blurb:
      "Use your existing OpenAI clients — just point them at our base URL and keep your code. " +
      "All requests return signed usage receipts; providers are paid weekly via Merkle proofs.",
  };

  const base = {
    url: "https://api.gpynet.com/v1",
    authHeader: "Authorization: Bearer GPYOU_API_KEY",
  };

  const cards = [
    {
      href: "/docs/api-reference/chat-completions",
      title: "Chat Completions",
      meta: "POST /chat/completions",
      desc:
        "Chat-style generation with streaming support. Tool calling parity where feasible.",
    },
    {
      href: "/docs/api-reference/embeddings",
      title: "Embeddings",
      meta: "POST /embeddings",
      desc:
        "Create dense vectors from text. Float or base64 output; batch multiple inputs.",
    },
    {
      href: "/docs/api-reference/rate-limits",
      title: "Rate Limits",
      meta: "RPM • TPM • Concurrency",
      desc:
        "Per-key ceilings with headers for remaining budget; best practices for backoff.",
    },
    {
      href: "/docs/api-reference/errors",
      title: "Errors",
      meta: "HTTP & JSON schema",
      desc:
        "Standardized error payloads (including 429/Retry-After) and troubleshooting tips.",
    },
    {
      href: "/docs/api-reference/headers",
      title: "VRAM Headers",
      meta: "Request/Response",
      desc:
        "Signature, request IDs, receipt exposure, and rate-limit headers returned by the gateway.",
    },
    {
      href: "/docs/api-reference/webhooks",
      title: "Webhooks",
      meta: "Event delivery",
      desc:
        "Delivery of usage events and receipt exports to your endpoint with signed payloads.",
    },
  ];

  const quicklinks = [
    { label: "Playground →", href: "/playground" },
    { label: "Pricing →", href: "/pricing" },
    { label: "On-Chain →", href: "/docs/onchain" },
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
              <Link
                key={q.href}
                href={q.href}
                className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
              >
                {q.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* GETTING STARTED */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-2xl font-semibold">Base URL & auth</h2>
            <div className="mt-3 text-sm text-neutral-400">Base URL</div>
            <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{base.url}</pre>
            <div className="mt-2 text-sm text-neutral-400">Auth header</div>
            <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{base.authHeader}</pre>
            <p className="mt-3 text-xs text-neutral-500">
              Compatible with OpenAI SDKs — set <span className="font-mono">baseURL</span> and keep your code.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold">Quick starts</h3>
            <div className="mt-3 grid gap-4">
              <div>
                <div className="text-sm text-neutral-400">Node (OpenAI SDK)</div>
                <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${base.url}", apiKey: process.env.GPYOU_API_KEY });

// Chat
await client.chat.completions.create({ model: "gpy-chat", messages: [{ role: "user", content: "Hello!" }] });

// Embeddings
await client.embeddings.create({ model: "gpy-embed", input: "The quick brown fox" });`}</pre>
              </div>
              <div>
                <div className="text-sm text-neutral-400">Python (OpenAI SDK)</div>
                <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{`from openai import OpenAI
import os
client = OpenAI(base_url="${base.url}", api_key=os.getenv("GPYOU_API_KEY"))

client.chat.completions.create(model="gpy-chat", messages=[{"role":"user","content":"Hello!"}])
client.embeddings.create(model="gpy-embed", input="The quick brown fox")`}</pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* DIRECTORY CARDS */}
      <section className="px-6 py-10">
        <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-2">
          {cards.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="group rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:bg-neutral-900/60"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-neutral-50">{c.title}</h2>
                <span className="text-xs text-neutral-400">{c.meta}</span>
              </div>
              <p className="mt-2 text-neutral-300">{c.desc}</p>
              <div className="mt-4 text-sm text-neutral-400 group-hover:underline">
                Open docs →
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* NOTES */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h3 className="text-lg font-semibold">Notes</h3>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              Streaming is supported on <span className="font-mono">/chat/completions</span> via <span className="font-mono">text/event-stream</span>.
            </li>
            <li>
              Every response includes VRAM headers (request IDs, rate-limit budget) and a signed usage receipt (see{" "}
              <Link className="underline" href="/docs/api-reference/headers">VRAM Headers</Link>).
            </li>
            <li>
              Billing is per-token: chat uses input <em>and</em> output tokens; embeddings bill inputs only.
            </li>
          </ul>
        </div>
      </section>
    </main>
  );
}
