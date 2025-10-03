import Link from "next/link";
import { forModel } from "@/lib/pricing";

export default async function ChatCompletionsPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
    Cout: nano.usd_per_1k_output * 1000,
  };
  const hero = {
    title: "Chat Completions",
    kicker: "API Reference • OpenAI-compatible",
    blurb:
      "Drop-in endpoint for chat-style generation. Use your existing OpenAI client, point it at our base URL, and go. Each request yields a signed usage receipt.",
  };

  const base = {
    url: "https://api.gpynet.com/v1",
    endpoint: "/chat/completions",
    model: "gpy-chat",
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
            <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">API Index</Link>
            <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">VRAM Headers</Link>
            <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">Rate limits</Link>
            <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">Errors</Link>
          </div>
        </div>
      </section>

      {/* ENDPOINT & AUTH */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Endpoint & auth</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Base URL</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`${base.url}`}</pre>
              <div className="mt-2 text-sm text-neutral-400">Endpoint</div>
              <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{`POST ${base.url}${base.endpoint}`}</pre>
              <div className="mt-2 text-sm text-neutral-400">Auth</div>
              <pre className="mt-1 overflow-x-auto text-sm leading-6 text-neutral-200">{`Authorization: Bearer GPYOU_API_KEY`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Quick example (cURL)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`curl ${base.url}${base.endpoint} \\
  -H "Authorization: Bearer GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${base.model}",
    "messages": [
      {"role":"system","content":"You are a helpful assistant."},
      {"role":"user","content":"Write a friendly welcome message for new users."}
    ]
  }'`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Works with standard OpenAI client libraries; just set <span className="font-mono">baseURL</span> to our endpoint.
          </p>
        </div>
      </section>

      {/* REQUEST BODY */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Request body</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Minimal</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "model": "${base.model}",
  "messages": [
    {"role": "system", "content": "You are a helpful assistant."},
    {"role": "user", "content": "Say hello!"}
  ]
}`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Common params</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "model": "gpy-chat",
  "messages": [...],
  "stream": false,              // true for SSE streaming
  "temperature": 0.7,
  "max_tokens": 512,
  "top_p": 1.0,
  "stop": null,
  // Preview (parity where feasible):
  "tools": [/* OpenAI tool schema */],
  "tool_choice": "auto"
}`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Tool-calling support aims for OpenAI parity where feasible; see changelog for feature status.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* RESPONSE SHAPE */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Response</h2>
          <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "id": "chatcmpl-abc123",
  "object": "chat.completion",
  "created": 1724551002,
  "model": "gpy-chat",
  "choices": [
    {
      "index": 0,
      "message": { "role": "assistant", "content": "Hello there! 👋" },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 9,
    "completion_tokens": 5,
    "total_tokens": 14
  }
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            Streaming returns chunked <span className="font-mono">chat.completion.chunk</span> events via <span className="font-mono">text/event-stream</span>.
          </p>
        </div>
      </section>

      {/* STREAMING */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Streaming</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Node (OpenAI SDK)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${base.url}", apiKey: process.env.GPYOU_API_KEY });

const stream = await client.chat.completions.create({
  model: "${base.model}",
  stream: true,
  messages: [
    { role: "system", content: "You are a helpful assistant." },
    { role: "user", content: "Stream a short greeting." }
  ],
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content || "");
}`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">cURL (SSE)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`curl -N ${base.url}${base.endpoint} \\
  -H "Authorization: Bearer GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${base.model}",
    "stream": true,
    "messages": [{"role":"user","content":"Stream please"}]
  }'`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            The event stream ends with <span className="font-mono">[DONE]</span>.
          </p>
        </div>
      </section>

      {/* SDK QUICK STARTS */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">SDK quick starts</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Node</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${base.url}", apiKey: process.env.GPYOU_API_KEY });

const res = await client.chat.completions.create({
  model: "${base.model}",
  messages: [
    { role: "system", content: "You are a helpful assistant." },
    { role: "user", content: "Write a friendly welcome message for new users." }
  ]
});

console.log(res.choices[0].message.content);`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Python</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`from openai import OpenAI
import os

client = OpenAI(base_url="${base.url}", api_key=os.getenv("GPYOU_API_KEY"))

resp = client.chat.completions.create(
    model="${base.model}",
    messages=[
        {"role":"system","content":"You are a helpful assistant."},
        {"role":"user","content":"Write a friendly welcome message for new users."}
    ],
)

print(resp.choices[0].message.content)`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* RECEIPTS & BILLING */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Signed receipts & weekly payouts</h2>
          <p className="mt-2 text-neutral-300">
            Every request generates a tamper-evident usage receipt, co-signed by the gateway and the provider.
            Receipts aggregate into a weekly Merkle root posted on-chain. Providers claim GPY with a Merkle proof.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "customer_id": "acct_123",
  "model_tier": "Nano|Small|Large",
  "prompt_tokens": 412,
  "output_tokens": 1024,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} },
  "ts_start": 1724551001,
  "ts_end": 1724551002,
  "status": "ok",
  "gateway_sig": "0x…",
  "provider_sig": "0x…"
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            See <Link className="underline" href="/docs/api-reference/headers">VRAM headers</Link> for receipt exposure in responses.
          </p>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <Link href="/docs/api-reference/embeddings" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">Next: Embeddings</Link>
          <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">Rate limits</Link>
          <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">Errors</Link>
          <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">VRAM headers</Link>
          <Link href="/docs/api-reference/webhooks" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">Webhooks</Link>
        </div>
      </section>
    </main>
  );
}
