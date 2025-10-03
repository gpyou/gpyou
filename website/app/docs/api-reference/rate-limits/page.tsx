import Link from "next/link";

export default function RateLimitsPage() {
  const hero = {
    title: "Rate Limits",
    kicker: "API Reference • OpenAI-compatible",
    blurb:
      "Our gateway enforces request, token, and concurrency limits per API key and model tier. Limits are designed to protect providers and keep tail latency low. Most apps never notice them; heavy callers should implement backoff.",
  };

  const defaults = [
    {
      tier: "Nano",
      rpm: 60,
      tpm: 60_000,
      conc: 5,
      notes: "Good for prototyping and light prod traffic.",
    },
    {
      tier: "Small",
      rpm: 120,
      tpm: 120_000,
      conc: 10,
      notes: "For steady prod usage; upgrade path available.",
    },
    {
      tier: "Large",
      rpm: 240,
      tpm: 300_000,
      conc: 15,
      notes: "Higher ceilings; streaming encouraged for long outputs.",
    },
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
            <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">API Index</Link>
            <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">VRAM headers</Link>
            <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">Errors</Link>
          </div>
        </div>
      </section>

      {/* SUMMARY */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">What we enforce</h2>
          <ul className="mt-3 list-disc pl-5 text-neutral-300">
            <li><span className="font-medium">RPM</span>: requests per minute per key, per endpoint.</li>
            <li><span className="font-medium">TPM</span>: tokens per minute (inputs + outputs for chat; inputs only for embeddings).</li>
            <li><span className="font-medium">Concurrency</span>: max in-flight requests per key (streaming counts toward this).</li>
            <li><span className="font-medium">Fair-use burst</span>: short bursts are smoothed by a token-bucket; headers expose remaining budget.</li>
          </ul>
          <p className="mt-3 text-xs text-neutral-500">
            Actual limits can differ by account and region. Your live numbers are returned in response headers and shown in the dashboard.
          </p>
        </div>
      </section>

      {/* DEFAULTS */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Default ceilings (typical)</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {defaults.map((d) => (
              <div key={d.tier} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-sm uppercase tracking-wide text-neutral-400">{d.tier}</div>
                <div className="mt-2 space-y-1 text-neutral-200">
                  <div><span className="text-neutral-400">RPM</span>: {d.rpm.toLocaleString()}</div>
                  <div><span className="text-neutral-400">TPM</span>: {d.tpm.toLocaleString()}</div>
                  <div><span className="text-neutral-400">Concurrency</span>: {d.conc.toLocaleString()}</div>
                </div>
                <div className="mt-2 text-sm text-neutral-400">{d.notes}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Need more? Use streaming, batch embeddings, or request a limit increase in the dashboard.
          </p>
        </div>
      </section>

      {/* HEADERS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Headers you’ll see</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Standard</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`X-RateLimit-Limit: 120         // RPM ceiling
X-RateLimit-Remaining: 87      // requests left in window
X-RateLimit-Reset: 1724551060  // UNIX epoch seconds

X-TokenLimit-Limit: 120000     // TPM ceiling
X-TokenLimit-Remaining: 84562  // tokens left in window
X-TokenLimit-Reset: 1724551060 // UNIX epoch seconds`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                These are per API key, per endpoint, and may vary across regions.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">When throttled (HTTP 429)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`Retry-After: 2                 // seconds until safe retry`}</pre>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "error": {
    "type": "rate_limit_exceeded",
    "message": "TPM exceeded for model gpy-chat",
    "retry_after": 2,
    "reset_at": 1724551060
  }
}`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            See <Link className="underline" href="/docs/api-reference/errors">Errors</Link> for the full error schema.
          </p>
        </div>
      </section>

      {/* BEST PRACTICES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Best practices</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Backoff with jitter</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`// Node / TypeScript
async function withBackoff(fn, max = 5) {
  let delay = 500; // ms
  for (let i = 0; i < max; i++) {
    try { return await fn(); }
    catch (e: any) {
      if (e.status !== 429) throw e;
      const retry = Number(e.headers?.["retry-after"]) * 1000 || delay;
      const jitter = Math.floor(Math.random() * 250);
      await new Promise(r => setTimeout(r, retry + jitter));
      delay = Math.min(delay * 2, 8000);
    }
  }
  throw new Error("rate limit: retries exhausted");
}`}</pre>
              <ul className="mt-3 list-disc pl-5 text-neutral-300 text-sm">
                <li>Honor <span className="font-mono">Retry-After</span> when present.</li>
                <li>Cap exponential growth; always add small jitter.</li>
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Streaming & batching</div>
              <ul className="mt-2 list-disc pl-5 text-neutral-300">
                <li><span className="font-medium">Chat:</span> Prefer <span className="font-mono">stream: true</span> for long outputs (reduces peak TPM).</li>
                <li><span className="font-medium">Embeddings:</span> Batch multiple texts into one call (one RPM hit, shared TPM).</li>
                <li>Use <span className="font-mono">max_tokens</span> to bound output tokens and stay under TPM.</li>
                <li>Avoid “spray and pray” concurrency; keep in-flight requests under your limit.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* CONCURRENCY & STREAMING RULES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Concurrency & streaming rules</h2>
          <ul className="mt-3 list-disc pl-5 text-neutral-300">
            <li>Each streaming connection counts as one in-flight request until it finishes.</li>
            <li>We may cap individual stream duration to protect tail latency.</li>
            <li>Server-retries (on transient provider failover) don’t count against your RPM, but tokens consumed always count toward TPM.</li>
          </ul>
        </div>
      </section>

      {/* LIMIT INCREASES */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Requesting higher limits</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Prove stable traffic patterns and low error rates.</li>
            <li>Use streaming and batching where appropriate.</li>
            <li>Ensure reasonable <span className="font-mono">max_tokens</span> and <span className="font-mono">temperature</span> for your use case.</li>
          </ul>
          <p className="mt-3 text-xs text-neutral-500">
            Your account’s live limits are visible in headers and the dashboard. Increase requests are self-serve there.
          </p>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">Next: Errors</Link>
          <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">VRAM headers</Link>
          <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">API Index</Link>
        </div>
      </section>
    </main>
  );
}
