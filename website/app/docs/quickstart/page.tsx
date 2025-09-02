"use client";

import { useState } from "react";
import Link from "next/link";

type Lang = "javascript" | "python" | "curl";

const BASE_URL = "https://api.gpynet.com/v1";

const SNIPPETS = {
  first: {
    javascript: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${BASE_URL}",
  apiKey: process.env.GPYOU_API_KEY, // set in your env
});

async function main() {
  const chat = await client.chat.completions.create({
    model: "gpy/llama-3.1-8b-instruct",
    messages: [{ role: "user", content: "Say hello from GPYou." }],
  });

  console.log(chat.choices[0].message.content);
}
main();`,
    python: `import os
from openai import OpenAI

client = OpenAI(
  base_url="${BASE_URL}",
  api_key=os.getenv("GPYOU_API_KEY"),
)

resp = client.chat.completions.create(
  model="gpy/llama-3.1-8b-instruct",
  messages=[{"role":"user","content":"Say hello from GPYou."}],
)
print(resp.choices[0].message.content)`,
    curl: `curl ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model":"gpy/llama-3.1-8b-instruct",
    "messages":[{"role":"user","content":"Say hello from GPYou."}]
  }'`,
  },
  streaming: {
    javascript: `import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${BASE_URL}", apiKey: process.env.GPYOU_API_KEY });

const stream = await client.chat.completions.create({
  model: "gpy/llama-3.1-8b-instruct",
  messages: [{ role: "user", content: "Stream one sentence word-by-word." }],
  stream: true,
});

for await (const chunk of stream) {
  const delta = chunk.choices?.[0]?.delta?.content;
  if (delta) process.stdout.write(delta);
}`,
    python: `import os, sys
from openai import OpenAI

client = OpenAI(base_url="${BASE_URL}", api_key=os.getenv("GPYOU_API_KEY"))

with client.chat.completions.stream(
  model="gpy/llama-3.1-8b-instruct",
  messages=[{"role":"user","content":"Stream one sentence word-by-word."}],
) as stream:
  for event in stream:
    if event.type == "chat.completion.chunk":
      delta = event.data.choices[0].delta.get("content") or ""
      sys.stdout.write(delta)`,
    curl: `# SSE stream (token-by-token). Note: -N disables buffering.
curl -N ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model":"gpy/llama-3.1-8b-instruct",
    "messages":[{"role":"user","content":"Stream one sentence word-by-word."}],
    "stream": true
  }'`,
  },
  jsonMode: {
    javascript: `import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${BASE_URL}", apiKey: process.env.GPYOU_API_KEY });

const out = await client.chat.completions.create({
  model: "gpy/llama-3.1-8b-instruct",
  messages: [{ role: "user", content: "Return a JSON object with {city, tempC} for Chicago today." }],
  response_format: { type: "json_object" }, // force valid JSON
});
console.log(out.choices[0].message.content);`,
    python: `from openai import OpenAI
import os, json

client = OpenAI(base_url="${BASE_URL}", api_key=os.getenv("GPYOU_API_KEY"))
resp = client.chat.completions.create(
  model="gpy/llama-3.1-8b-instruct",
  messages=[{"role":"user","content":"Return a JSON object with {city, tempC} for Chicago today."}],
  response_format={"type":"json_object"},
)
print(json.loads(resp.choices[0].message.content))`,
    curl: `curl ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model":"gpy/llama-3.1-8b-instruct",
    "response_format":{"type":"json_object"},
    "messages":[{"role":"user","content":"Return a JSON object with {city, tempC} for Chicago today."}]
  }'`,
  },
  embeddings: {
    javascript: `import OpenAI from "openai";
const client = new OpenAI({ baseURL: "${BASE_URL}", apiKey: process.env.GPYOU_API_KEY });

const emb = await client.embeddings.create({
  model: "gpy/all-minilm-l6-v2",
  input: ["GPYou makes OpenAI-compatible APIs cheaper and private by default."]
});
console.log(emb.data[0].embedding.length);`,
    python: `from openai import OpenAI
import os
client = OpenAI(base_url="${BASE_URL}", api_key=os.getenv("GPYOU_API_KEY"))

emb = client.embeddings.create(
  model="gpy/all-minilm-l6-v2",
  input=["GPYou makes OpenAI-compatible APIs cheaper and private by default."]
)
print(len(emb.data[0].embedding))`,
    curl: `curl ${BASE_URL}/embeddings \\
  -H "Authorization: Bearer $GPYOU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model":"gpy/all-minilm-l6-v2",
    "input":["GPYou makes OpenAI-compatible APIs cheaper and private by default."]
  }'`,
  },
};

export default function ApiQuickstartPage() {
  const [lang, setLang] = useState<Lang>("javascript");

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      alert("Copied!");
    } catch {
      alert("Press Ctrl/Cmd+C to copy.");
    }
  }

  const Tab = ({ id, label }: { id: Lang; label: string }) => {
    const active = lang === id;
    return (
      <button
        onClick={() => setLang(id)}
        className={[
          "rounded-lg border px-3 py-1.5 text-xs",
          active
            ? "border-[var(--c-verdigris)] bg-neutral-900 text-neutral-100"
            : "border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:bg-neutral-900/70",
        ].join(" ")}
      >
        {label}
      </button>
    );
  };

  const Code = ({ text }: { text: string }) => (
    <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-neutral-400">Example</div>
        <button
          onClick={() => copy(text)}
          className="rounded-lg border border-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-900/60"
        >
          Copy
        </button>
      </div>
      <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{text}</pre>
    </div>
  );

  return (
    <main>
      {/* Hero */}
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-5xl">
          <h1 className="text-3xl font-semibold md:text-4xl">
            OpenAI-compatible API quickstart
          </h1>
          <p className="mt-4 text-neutral-300">
            Point your existing OpenAI client to <span className="font-medium">{BASE_URL}</span>,
            use your project key, and you’re live. Streaming, JSON mode, embeddings—everything you expect.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 text-xs">
            <Link href="/playground" className="rounded-xl bg-[var(--c-copper)] px-4 py-2 font-medium text-neutral-900 hover:brightness-95">
              Try in Playground
            </Link>
            <Link href="/models" className="rounded-xl border border-neutral-800 px-4 py-2 hover:bg-neutral-900/40">
              Browse models
            </Link>
            <Link href="/pricing" className="rounded-xl border border-neutral-800 px-4 py-2 hover:bg-neutral-900/40">
              Pricing
            </Link>
            <Link href="/docs/api-reference" className="rounded-xl border border-neutral-800 px-4 py-2 hover:bg-neutral-900/40">
              API reference
            </Link>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Content logging is <span className="font-medium">off by default</span>. Configure in{" "}
            <Link className="underline" href="/docs/api-reference/headers">API headers</Link> or project settings.
          </p>
        </div>
      </section>

      {/* Step 1 */}
      <section className="px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 md:col-span-2">
            <h2 className="text-xl font-semibold" style={{ color: "var(--c-verdigris)" }}>
              1) Get a project key
            </h2>
            <p className="mt-2 text-neutral-300">
              Create an account, open the Dashboard, and generate a scoped API key
              (rotate any time; IP allowlists optional).
            </p>
            <div className="mt-3 text-xs text-neutral-500">
              Base URL: <code className="rounded bg-neutral-950 px-1 py-0.5">{BASE_URL}</code> •
              Auth: <code className="rounded bg-neutral-950 px-1 py-0.5">Authorization: Bearer &lt;project_key&gt;</code>
            </div>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-sm font-semibold" style={{ color: "var(--c-verdigris)" }}>Sponsored credits</h3>
            <p className="mt-2 text-xs text-neutral-400">
              New projects receive free test credits. Add a card later to keep going; usage rebates in GPY may be enabled for paid usage.
            </p>
          </div>
        </div>
      </section>

      {/* Step 2: First request */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold">2) Make your first request</h2>
          <p className="mt-2 text-neutral-300">
            Works with the official OpenAI SDKs—just set <code className="rounded bg-neutral-950 px-1 py-0.5">baseURL</code> and your key.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Language:</span>
            <Tab id="javascript" label="JavaScript" />
            <Tab id="python" label="Python" />
            <Tab id="curl" label="curl" />
          </div>

          <Code text={SNIPPETS.first[lang]} />
          <p className="mt-3 text-xs text-neutral-500">
            Not sure which model to use? Start with{" "}
            <code className="rounded bg-neutral-950 px-1 py-0.5">gpy/llama-3.1-8b-instruct</code> or{" "}
            <code className="rounded bg-neutral-950 px-1 py-0.5">gpy/mistral-7b-instruct</code>. See{" "}
            <Link className="underline" href="/models">/models</Link> for the current catalog.
          </p>
        </div>
      </section>

      {/* Step 3: Streaming */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold">3) Stream tokens</h2>
          <p className="mt-2 text-neutral-300">
            Enable <code className="rounded bg-neutral-950 px-1 py-0.5">stream: true</code> and iterate chunks as they arrive.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Language:</span>
            <Tab id="javascript" label="JavaScript" />
            <Tab id="python" label="Python" />
            <Tab id="curl" label="curl" />
          </div>

          <Code text={SNIPPETS.streaming[lang]} />
        </div>
      </section>

      {/* Step 4: JSON mode */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold">4) JSON mode (structured output)</h2>
          <p className="mt-2 text-neutral-300">Force the model to return a well-formed JSON object.</p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Language:</span>
            <Tab id="javascript" label="JavaScript" />
            <Tab id="python" label="Python" />
            <Tab id="curl" label="curl" />
          </div>

          <Code text={SNIPPETS.jsonMode[lang]} />
        </div>
      </section>

      {/* Step 5: Embeddings */}
      <section className="px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-xl font-semibold">5) Embeddings</h2>
          <p className="mt-2 text-neutral-300">Vectorize text for search and RAG pipelines.</p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Language:</span>
            <Tab id="javascript" label="JavaScript" />
            <Tab id="python" label="Python" />
            <Tab id="curl" label="curl" />
          </div>

          <Code text={SNIPPETS.embeddings[lang]} />
        </div>
      </section>

      {/* Next steps */}
      <section className="px-6 pb-24">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-sm font-semibold" style={{ color: "var(--c-verdigris)" }}>Switch from OpenAI</h3>
            <p className="mt-2 text-neutral-300 text-sm">
              It’s usually just base URL + key. See{" "}
              <Link className="underline" href="/docs/guides/switch-from-openai">our guide</Link> for copy-paste diffs.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-sm font-semibold" style={{ color: "var(--c-verdigris)" }}>Headers & limits</h3>
            <p className="mt-2 text-neutral-300 text-sm">
              Configure logging, idempotency, and tracing in{" "}
              <Link className="underline" href="/docs/api-reference/headers">API headers</Link>. See{" "}
              <Link className="underline" href="/docs/api-reference/rate-limits">rate limits</Link> and{" "}
              <Link className="underline" href="/status">status</Link>.
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-sm font-semibold" style={{ color: "var(--c-verdigris)" }}>Prefer a UI?</h3>
            <p className="mt-2 text-neutral-300 text-sm">
              Try <Link className="underline" href="/studio">GPYou Studio</Link> to generate images & video with credits—no API key required.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
