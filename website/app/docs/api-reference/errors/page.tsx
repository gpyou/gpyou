import Link from "next/link";

export default function ApiErrorsPage() {
  const hero = {
    title: "Errors",
    kicker: "API Reference • OpenAI-compatible",
    blurb:
      "Standard HTTP status codes with OpenAI-style JSON error objects. Responses always include a request ID in headers; rate-limit and token budgets are also exposed via headers.",
  };

  const matrix = [
    { http: 400, type: "invalid_request_error",    label: "Bad request (missing/invalid params)" },
    { http: 401, type: "authentication_error",     label: "Missing/invalid API key" },
    { http: 403, type: "permission_error",         label: "Key exists, but action/model not allowed" },
    { http: 404, type: "not_found_error",          label: "Endpoint or model not found" },
    { http: 409, type: "conflict_error",           label: "Idempotency key reuse with different body" },
    { http: 422, type: "invalid_request_error",    label: "Semantically invalid payload" },
    { http: 429, type: "rate_limit_exceeded",      label: "RPM/TPM or concurrency exceeded" },
    { http: 500, type: "internal_server_error",    label: "Unexpected gateway error" },
    { http: 502, type: "bad_gateway",              label: "Provider failed; retries exhausted" },
    { http: 503, type: "service_unavailable",      label: "Temporarily overloaded/maintenance" },
    { http: 504, type: "gateway_timeout",          label: "Upstream timed out" },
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
            <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">Rate limits</Link>
            <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">VRAM headers</Link>
          </div>
        </div>
      </section>

      {/* ERROR OBJECT */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">JSON error object</h2>
          <p className="mt-2 text-neutral-300">
            Errors return non-2xx HTTP status codes and an OpenAI-style JSON body. The response also includes 
            <span className="font-mono"> X-Request-Id</span> and (when throttled) <span className="font-mono">Retry-After</span> headers.
          </p>
          <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "error": {
    "type": "invalid_request_error",
    "message": "The 'messages' field is required.",
    "param": "messages",
    "code": "missing_required_field"
  }
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            Correlate incidents using <span className="font-mono">X-Request-Id</span> (see <Link className="underline" href="/docs/api-reference/headers">VRAM Headers</Link>).
          </p>
        </div>
      </section>

      {/* STATUS MATRIX */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Status codes & types</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {matrix.map((m) => (
              <div key={m.http} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-sm uppercase tracking-wide text-neutral-400">{m.http}</div>
                <div className="mt-1 font-mono text-neutral-200">{m.type}</div>
                <div className="mt-1 text-neutral-400">{m.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* COMMON EXAMPLES */}
      <section className="px-6 py-10">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-2">
          {/* 401 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">401 — authentication_error</h3>
            <p className="mt-1 text-neutral-300">Missing or invalid API key.</p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 401 Unauthorized
X-Request-Id: req_abc123

{
  "error": {
    "type": "authentication_error",
    "message": "No API key provided. Set 'Authorization: Bearer <key>'"
  }
}`}</pre>
          </div>

          {/* 403 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">403 — permission_error</h3>
            <p className="mt-1 text-neutral-300">The key is valid but cannot access the requested model/action.</p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 403 Forbidden
X-Request-Id: req_def456

{
  "error": {
    "type": "permission_error",
    "message": "Model 'gpy-chat' not enabled for this account.",
    "code": "model_not_allowed"
  }
}`}</pre>
          </div>

          {/* 404 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">404 — not_found_error</h3>
            <p className="mt-1 text-neutral-300">Unknown endpoint or model.</p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 404 Not Found
X-Request-Id: req_xyz999

{
  "error": {
    "type": "not_found_error",
    "message": "Model 'gpy-ultra' does not exist.",
    "code": "model_not_found"
  }
}`}</pre>
          </div>

          {/* 409 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">409 — conflict_error</h3>
            <p className="mt-1 text-neutral-300">
              The same <span className="font-mono">Idempotency-Key</span> was reused with different payloads.
            </p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 409 Conflict
X-Request-Id: req_idem123

{
  "error": {
    "type": "conflict_error",
    "message": "Idempotency-Key reused with mismatched body.",
    "code": "idempotency_mismatch"
  }
}`}</pre>
          </div>

          {/* 422 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">422 — invalid_request_error</h3>
            <p className="mt-1 text-neutral-300">Payload is well-formed JSON but invalid.</p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 422 Unprocessable Entity
X-Request-Id: req_ghi789

{
  "error": {
    "type": "invalid_request_error",
    "message": "max_tokens must be between 1 and 8192.",
    "param": "max_tokens",
    "code": "out_of_range"
  }
}`}</pre>
          </div>

          {/* 429 */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">429 — rate_limit_exceeded</h3>
            <p className="mt-1 text-neutral-300">
              RPM/TPM/concurrency exceeded. We include <span className="font-mono">Retry-After</span>.
            </p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 429 Too Many Requests
X-Request-Id: req_rl1
Retry-After: 2

{
  "error": {
    "type": "rate_limit_exceeded",
    "message": "TPM exceeded for model gpy-chat.",
    "retry_after": 2,
    "reset_at": 1724551060,
    "code": "tpm_exceeded"
  }
}`}</pre>
          </div>

          {/* 5xx */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6">
            <h3 className="text-lg font-semibold">5xx — transient upstream errors</h3>
            <p className="mt-1 text-neutral-300">
              The gateway retried providers automatically; if all fail, we return 502/503/504.
            </p>
            <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 502 Bad Gateway
X-Request-Id: req_up1

{
  "error": {
    "type": "bad_gateway",
    "message": "All providers failed for this request. Try again.",
    "code": "provider_unavailable"
  }
}`}</pre>
          </div>
        </div>
      </section>

      {/* STREAMING FAILURES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Streaming requests</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Errors terminate the stream and return a non-2xx status with a JSON error body.</li>
            <li>Server-side retries on transient provider errors occur automatically before failing.</li>
            <li>Honor <span className="font-mono">Retry-After</span> for 429 and implement backoff with jitter.</li>
          </ul>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Node (OpenAI SDK)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import OpenAI from "openai";
const client = new OpenAI({ baseURL: "https://api.gpynet.com/v1", apiKey: process.env.GPYOU_API_KEY });

try {
  const stream = await client.chat.completions.create({
    model: "gpy-chat", stream: true, messages: [{ role: "user", content: "Hello" }],
  });
  for await (const chunk of stream) process.stdout.write(chunk.choices[0]?.delta?.content || "");
} catch (e: any) {
  const status = e.status;
  const reqId = e.headers?.["x-request-id"];
  if (status === 429) { /* inspect Retry-After, backoff, retry */ }
  else { console.error("error", status, reqId, e?.message); }
}`}</pre>
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Python (OpenAI SDK)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`from openai import OpenAI, APIError
client = OpenAI(base_url="https://api.gpynet.com/v1", api_key="...")

try:
    stream = client.chat.completions.create(
        model="gpy-chat", stream=True, messages=[{"role":"user","content":"Hello"}]
    )
    for event in stream:
        print(event.choices[0].delta.get("content", ""), end="")
except APIError as e:
    status = getattr(e, "status", None)
    req_id = e.headers.get("x-request-id") if hasattr(e, "headers") else None
    print("error", status, req_id, e.message)`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* BEST PRACTICES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Best practices</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Validate payloads client-side (types & ranges) to avoid 400/422.</li>
            <li>Use idempotency for retriable operations to guard against duplicate work.</li>
            <li>Implement exponential backoff with jitter; cap retries for user-facing latency.</li>
            <li>Log <span className="font-mono">X-Request-Id</span> for every error to speed up support.</li>
            <li>For long outputs, prefer streaming to reduce peak TPM and 429s.</li>
          </ul>
          <p className="mt-3 text-xs text-neutral-500">
            See <Link className="underline" href="/docs/api-reference/rate-limits">Rate limits</Link> and{" "}
            <Link className="underline" href="/docs/api-reference/headers">VRAM headers</Link> for request/response headers.
          </p>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <Link href="/docs/api-reference/headers" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Next: VRAM headers
          </Link>
          <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Back: Rate limits
          </Link>
          <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            API Index
          </Link>
        </div>
      </section>
    </main>
  );
}
