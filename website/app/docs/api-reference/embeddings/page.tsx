// app/docs/api-reference/embeddings/page.tsx
import Link from "next/link";
import { forModel } from "@/lib/pricing";

export default async function EmbeddingsPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
  };
  const hero = {
    title: "Embeddings",
    kicker: "API Reference • OpenAI-compatible",
    blurb:
      "Create dense vector representations for search, RAG, and clustering. Use your existing OpenAI client; just set baseURL and your project key. Billing counts input tokens only.",
  };

  const base = {
    url: "https://api.gpynet.com/v1",
    endpoint: "/embeddings",
    model: "gpy-embed",
    authHeader: "Authorization: Bearer GPYOU_API_KEY",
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
            <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              API Index
            </Link>
            <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              VRAM headers
            </Link>
            <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              Rate limits
            </Link>
            <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              Errors
            </Link>
          </div>
        </div>
      </section>

      {/* ENDPOINT & AUTH */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-2xl font-semibold">Endpoint &amp; auth</h2>

            <div className="mt-3 text-sm text-neutral-400">Base URL</div>
            <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{base.url}</pre>

            <div className="mt-2 text-sm text-neutral-400">Endpoint</div>
            <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{`POST ${base.url}${base.endpoint}`}</pre>

            <div className="mt-2 text-sm text-neutral-400">Auth header</div>
            <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{base.authHeader}</pre>

            <p className="mt-3 text-xs text-neutral-500">
              Works with OpenAI SDKs — set <span className="font-mono">baseURL</span> and keep the same client code.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold">Quick starts</h3>

            <div className="mt-3 grid gap-4">
              <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm text-neutral-400">Node (OpenAI SDK)</div>
                <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${base.url}", apiKey: process.env.GPYOU_API_KEY });

const out = await client.embeddings.create({
  model: "${base.model}",
  input: "The quick brown fox jumps over the lazy dog."
});

console.log(out.data[0].embedding.length);`}</pre>
              </div>

              <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm text-neutral-400">Python (OpenAI SDK)</div>
                <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`from openai import OpenAI
import os

client = OpenAI(base_url="${base.url}", api_key=os.getenv("GPYOU_API_KEY"))

res = client.embeddings.create(
    model="${base.model}",
    input="The quick brown fox jumps over the lazy dog."
)

print(len(res.data[0].embedding))`}</pre>
              </div>

              <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                <div className="text-sm text-neutral-400">cURL</div>
                <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`curl -s ${base.url}${base.endpoint} \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${base.model}",
    "input": "The quick brown fox jumps over the lazy dog."
  }'`}</pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* REQUEST BODY */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Request body</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h3 className="text-lg font-semibold">JSON fields</h3>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li><span className="font-mono">model</span> (string, required) — e.g. <span className="font-mono">{base.model}</span>.</li>
                <li><span className="font-mono">input</span> (string | string[] | object[]) — single string, an array of strings, or tokenized parts.</li>
                <li>
                  <span className="font-mono">encoding_format</span> (optional) —{" "}
                  <span className="font-mono">&quot;float&quot;</span> (default) or{" "}
                  <span className="font-mono">&quot;base64&quot;</span>.
                </li>
                <li><span className="font-mono">dimensions</span> (optional, number) — request a specific output size if the model supports it.</li>
                <li><span className="font-mono">user</span> (optional, string) — pass a stable end-user ID for abuse tracking.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <h3 className="text-lg font-semibold">Example</h3>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "model": "${base.model}",
  "input": [
    "red fox near a river bank",
    "forest animals playing in water"
  ],
  "encoding_format": "float"
}`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* RESPONSE SHAPE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Response shape</h2>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`{
  "object": "list",
  "data": [
    {
      "object": "embedding",
      "index": 0,
      "embedding": [0.0123, -0.0444, ...]
    },
    {
      "object": "embedding",
      "index": 1,
      "embedding": [0.0881, 0.0042, ...]
    }
  ],
  "model": "${base.model}",
  "usage": { "prompt_tokens": 24, "total_tokens": 24 }
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            Embeddings bill input tokens only. See <Link className="underline" href="/docs/api-reference/headers">VRAM headers</Link> for request IDs, rate-limit
            budgets, and signed receipt exposure in responses.
          </p>
        </div>
      </section>

      {/* BATCHING & LIMITS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Batching &amp; limits</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Send an array to embed multiple strings in one request; results preserve order by <span className="font-mono">index</span>.</li>
            <li>Token limits apply per item; very long items may be truncated by the model.</li>
            <li>Throughput is governed by your key&rsquo;s RPM/TPM and concurrency ceilings; see <Link className="underline" href="/docs/api-reference/rate-limits">Rate limits</Link>.</li>
            <li>Prefer batching 16–128 short texts per call to reduce overhead; avoid mixing extremely long with very short strings.</li>
          </ul>
        </div>
      </section>

      {/* RECEIPTS & BILLING */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Signed receipts &amp; weekly payouts</h2>
          <p className="mt-2 text-neutral-300">
            Every request produces a tamper-evident usage receipt that is co-signed by the gateway and provider. Receipts
            aggregate into a weekly on-chain Merkle root for provider claims.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "project_id": "acct_123",
  "model_id": "${base.model}",
  "prompt_tokens": 24,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)} },
  "ts_start": 1724551001,
  "ts_end": 1724551001,
  "status": "ok",
  "gateway_sig": "0x…",
  "provider_sig": "0x…"
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            See <Link className="underline" href="/docs/api-reference/headers">VRAM headers</Link> for receipt fields returned on responses.
          </p>
        </div>
      </section>

      {/* BEST PRACTICES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Best practices</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Normalize casing and strip punctuation consistently at index/query time.</li>
            <li>Use the same embedding model and dimension for both corpus and queries.</li>
            <li>Store vectors as <span className="font-mono">float32</span> unless you need <span className="font-mono">base64</span> to reduce payload size.</li>
            <li>For RAG, re-rank your top-k results (e.g., small cross-encoder) before calling chat.</li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Next: Rate limits
          </Link>
          <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            VRAM headers
          </Link>
          <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Errors
          </Link>
          <Link href="/docs/api-reference/chat-completions" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Chat Completions
          </Link>
          <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            API Index
          </Link>
        </div>
      </section>
    </main>
  );
}
