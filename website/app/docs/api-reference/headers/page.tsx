import Link from "next/link";
import { forModel } from "@/lib/pricing";
export const dynamic = "force-dynamic";

export default async function VramHeadersPage() {
  const nano = await forModel("nano");
  const unitPrices = {
    Cin: nano.usd_per_1k_prompt * 1000,
    Cout: nano.usd_per_1k_output * 1000,
  };
  const hero = {
    title: "VRAM Headers",
    kicker: "API Reference • Request/Response & Signed Receipts",
    blurb:
      "The gateway attaches request IDs, rate-limit budgets, and a signed usage receipt to responses. " +
      "You may also send idempotency keys and client request IDs on requests.",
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
            <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              Rate limits
            </Link>
            <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50">
              Errors
            </Link>
          </div>
        </div>
      </section>

      {/* REQUEST HEADERS */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Request headers (you send)</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold">Auth & content</h3>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`Authorization: Bearer GPYOU_API_KEY
Content-Type: application/json`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Works with OpenAI SDKs — set <span className="font-mono">baseURL</span> and keep your code.
              </p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h3 className="text-lg font-semibold">Idempotency & tracing (optional)</h3>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`Idempotency-Key: 0f2d7c2a-...-bd49
X-Client-Request-Id: checkout-#4182
X-User-Tag: project-alpha`}</pre>
              <ul className="mt-2 list-disc pl-5 text-neutral-300 text-sm">
                <li><span className="font-mono">Idempotency-Key</span> dedupes retried POSTs (409 on body mismatch).</li>
                <li><span className="font-mono">X-Client-Request-Id</span> is echoed back for your logs.</li>
                <li><span className="font-mono">X-User-Tag</span> is an optional audit label (shown in your dashboard).</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* RESPONSE HEADERS */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Response headers (we send)</h2>

          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {/* Identity & tracing */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Identity & tracing</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`X-Request-Id: req_abc123
X-Client-Request-Id: checkout-#4182        // if provided
Idempotency-Key: 0f2d7c2a-...-bd49         // if provided
X-Region: us-east-1
X-Provider-Addr: 0xF3…9a                   // provider that served the job`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Log <span className="font-mono">X-Request-Id</span> with errors for faster support.
              </p>
            </div>

            {/* Rate limits */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Rate-limit budgets</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`X-RateLimit-Limit: 120
X-RateLimit-Remaining: 87
X-RateLimit-Reset: 1724551060

X-TokenLimit-Limit: 120000
X-TokenLimit-Remaining: 84562
X-TokenLimit-Reset: 1724551060`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                See the <Link className="underline" href="/docs/api-reference/rate-limits">Rate limits</Link> page for semantics.
              </p>
            </div>

            {/* Throttling */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Throttling</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`HTTP/1.1 429 Too Many Requests
Retry-After: 2`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                Back off using <span className="font-mono">Retry-After</span>; cap exponential growth and add jitter.
              </p>
            </div>

            {/* Signed receipt */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm font-medium">Signed usage receipt</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`X-GPY-Receipt: eyJ... (base64url JSON)
X-GPY-Receipt-Hash: 0x2f3c...                 // keccak256 over canonical fields
X-GPY-Receipt-Signature: 0x...                 // 65B ECDSA (EIP-191) by gateway`}</pre>
              <p className="mt-2 text-xs text-neutral-500">
                The underlying JSON mirrors the usage record used for weekly Merkle aggregation.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* RECEIPT SHAPE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Receipt JSON (decoded from <span className="font-mono">X-GPY-Receipt</span>)</h2>
          <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "request_id": "uuid",
  "provider": "0xProviderAddr",
  "customer_id": "acct_123",
  "model_tier": "Nano|Small|Large",
  "prompt_tokens": 412,
  "output_tokens": 1024,
  "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} },
  "ts_start": 1724551001,
  "ts_end": 1724551002,
  "status": "ok"
}`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            For embeddings, only <span className="font-mono">prompt_tokens</span> and <span className="font-mono">Cin</span> apply (no output tokens).
          </p>
        </div>
      </section>

      {/* VERIFY SIGNATURE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Verify the receipt signature</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {/* Node / viem */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Node (viem)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import { keccak256, toBytes, recoverAddress } from "viem";

const receiptB64 = res.headers.get("x-gpy-receipt");           // base64url
const receiptJson = JSON.parse(Buffer.from(receiptB64, "base64url").toString("utf8"));
const hashHeader = res.headers.get("x-gpy-receipt-hash");      // 0x...
const sig = res.headers.get("x-gpy-receipt-signature");        // 0x...

// Recompute the hash from canonical fields (must match your server's doc):
const enc = (r) => [
  r.request_id, r.provider, r.model_tier,
  String(r.prompt_tokens), String(r.output_tokens ?? 0),
  String(r.unit_prices?.Cin ?? 0), String(r.unit_prices?.Cout ?? 0),
  String(r.ts_start), String(r.ts_end), r.status
].join("|");

const localHash = keccak256(toBytes(enc(receiptJson)));        // 0x...
if (localHash !== hashHeader) throw new Error("hash mismatch");

// Recover signer (gateway):
const signer = await recoverAddress({ hash: hashHeader, signature: sig });
// Compare against the published gateway address in docs/dashboard
console.log("signed by", signer);`}</pre>
            </div>

            {/* Python */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Python (eth_keys)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import base64, hashlib
from eth_keys import keys

receipt_b64 = resp.headers["x-gpy-receipt"]
sig_hex = resp.headers["x-gpy-receipt-signature"]  # 65B ECDSA
hash_hex = resp.headers["x-gpy-receipt-hash"]

receipt = base64.urlsafe_b64decode(receipt_b64 + "==").decode("utf-8")
import json; r = json.loads(receipt)

def enc(r):
    parts = [
        r["request_id"], r["provider"], r["model_tier"],
        str(r.get("prompt_tokens",0)), str(r.get("output_tokens",0)),
        str(r.get("unit_prices",{}).get("Cin",0)), str(r.get("unit_prices",{}).get("Cout",0)),
        str(r["ts_start"]), str(r["ts_end"]), r["status"],
    ]
    return "|".join(parts).encode()

# keccak256
keccak = hashlib.new("keccak256")
keccak.update(enc(r)); local_hash = "0x"+keccak.hexdigest()
assert local_hash == hash_hex

sig = bytes.fromhex(sig_hex[2:])
pubkey = keys.ecdsa_recover(bytes.fromhex(hash_hex[2:]), sig)
print("signed by", pubkey.to_checksum_address())`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Signature scheme: ECDSA over <span className="font-mono">keccak256</span> of canonical fields (EIP-191 style). The recovered signer should match the published gateway address.
          </p>
        </div>
      </section>

      {/* STREAMING NOTES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Streaming (SSE) notes</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Headers (including the signed receipt) are on the HTTP response, not per chunk.</li>
            <li>The final <span className="font-mono">[DONE]</span> marks completion; the receipt covers the whole request.</li>
            <li>Each stream counts toward concurrency until closed (see Rate limits).</li>
          </ul>
        </div>
      </section>

      {/* PRIVACY */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Privacy & PII</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>Do not put PII in header values; use body fields for anything user-related.</li>
            <li><span className="font-mono">X-User-Tag</span> should be a non-PII label (e.g., project slug or internal ID).</li>
            <li>Receipts contain token counts and timing but not raw prompts/outputs.</li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <Link href="/docs/api-reference/webhooks" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Next: Webhooks
          </Link>
          <Link href="/docs/api-reference/rate-limits" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Rate limits
          </Link>
          <Link href="/docs/api-reference/errors" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            Errors
          </Link>
          <Link href="/docs/api-reference" className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50">
            API Index
          </Link>
        </div>
      </section>
    </main>
  );
}
