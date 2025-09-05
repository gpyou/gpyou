import { forModel } from "@/lib/pricing";

export default async function WebhooksPage() {
  const small = await forModel("small");
  const unitPrices = {
    Cin: small.usd_per_1k_prompt * 1000,
    Cout: small.usd_per_1k_output * 1000,
  };
  const hero = {
    title: "Webhooks",
    kicker: "API Reference • Event delivery & HMAC signing",
    blurb:
      "Receive real-time events (usage receipts, batch exports, payout notices) at your HTTPS endpoint. " +
      "Every delivery is HMAC-signed; retries follow exponential backoff until acknowledged.",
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
            <a
              href="/docs/api-reference"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              API Index
            </a>
            <a
              href="/docs/api-reference/headers"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Request headers
            </a>
            <a
              href="/docs/api-reference/errors"
              className="rounded-lg border border-neutral-800 px-3 py-2 hover:bg-neutral-900/50"
            >
              Errors
            </a>
          </div>
        </div>
      </section>

      {/* SETUP */}
      <section className="px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h2 className="text-2xl font-semibold">Register your endpoint</h2>
            <ol className="mt-3 list-decimal pl-5 text-neutral-300">
              <li>
                In the dashboard, create a webhook: provide an{" "}
                <span className="font-mono">https://</span> URL and select
                events.
              </li>
              <li>
                Copy the generated{" "}
                <span className="font-mono">WEBHOOK_SECRET</span> (keep it
                safe).
              </li>
              <li>
                Optionally enable: IP allowlist, dead-letter queue, and test
                deliveries.
              </li>
            </ol>
            <p className="mt-3 text-xs text-neutral-500">
              Timeouts: 10s; payload limit: 10&nbsp;MB. Respond quickly (2xx)
              and process work async.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h3 className="text-lg font-semibold">Delivery format</h3>
            <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`POST /your/endpoint HTTP/1.1
Content-Type: application/json
User-Agent: GPYou-Webhooks/1.0
X-GPY-Webhook-Id: evt_abc123
X-GPY-Webhook-Timestamp: 1724551002
X-GPY-Webhook-Signature: t=1724551002,v1=4f2c...   // HMAC-SHA256 over &quot;<timestamp>.<raw_body>&quot;

{
  "id": "evt_abc123",
  "type": "usage.receipt.created",
  "created": 1724551002,
  "data": { /* see payload examples below */ }
}`}</pre>
            <p className="mt-2 text-xs text-neutral-500">
              Always verify the signature against your{" "}
              <span className="font-mono">WEBHOOK_SECRET</span> before trusting
              the payload.
            </p>
          </div>
        </div>
      </section>

      {/* VERIFY SIGNATURE */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Verify the HMAC signature</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Node (Express)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`import crypto from "crypto";
import express from "express";
const app = express();

// IMPORTANT: use raw body to compute HMAC accurately
app.post("/webhooks/gpyou", express.raw({ type: "application/json" }), (req, res) => {
  const ts = req.header("x-gpy-webhook-timestamp");
  const sig = req.header("x-gpy-webhook-signature");      // "t=...,v1=..."
  const secret = process.env.WEBHOOK_SECRET!;
  const raw = req.body.toString("utf8");

  const payloadToSign = \`\${ts}.\${raw}\`;
  const hmac = crypto.createHmac("sha256", secret).update(payloadToSign).digest("hex");
  const v1 = new URLSearchParams(sig?.replaceAll(",", "&")).get("v1");
  const ok = crypto.timingSafeEqual(Buffer.from(hmac, "hex"), Buffer.from(v1 || "", "hex"));

  // optional: timestamp freshness (5 min)
  const fresh = Math.abs(Date.now()/1000 - Number(ts)) < 300;

  if (!ok || !fresh) return res.status(400).send("bad signature");
  // enqueue for async processing, ack fast:
  res.sendStatus(200);
});`}</pre>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <div className="text-sm text-neutral-400">Python (FastAPI)</div>
              <pre className="mt-2 overflow-x-auto text-sm leading-6 text-neutral-200">{`from fastapi import FastAPI, Request, Header, HTTPException
import hmac, hashlib, os, time

app = FastAPI()
SECRET = os.getenv("WEBHOOK_SECRET","")

@app.post("/webhooks/gpyou")
async def gpyou(req: Request,
                x_gpy_webhook_timestamp: str = Header(...),
                x_gpy_webhook_signature: str = Header(...)):
    raw = await req.body()
    base = f"{x_gpy_webhook_timestamp}.{raw.decode()}"
    digest = hmac.new(SECRET.encode(), base.encode(), hashlib.sha256).hexdigest()
    v = dict(kv.split("=") for kv in x_gpy_webhook_signature.split(","))
    v1 = v.get("v1","")
    if not hmac.compare_digest(digest, v1):
        raise HTTPException(status_code=400, detail="bad signature")
    if abs(time.time() - int(x_gpy_webhook_timestamp)) > 300:
        raise HTTPException(status_code=400, detail="stale")
    return {"ok": True}`}</pre>
            </div>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Signing scheme:{" "}
            <span className="font-mono">
              v1 = HMAC_SHA256(secret, &quot;&lt;timestamp&gt;.&lt;raw_body&gt;&quot;)
            </span>
            . Reject stale timestamps (&gt;5&nbsp;minutes).
          </p>
        </div>
      </section>

      {/* EVENT TYPES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Event types & payloads</h2>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {/* usage.receipt.created */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                usage.receipt.created
              </div>
              <p className="mt-1 text-neutral-300">
                One event per successful API request. Mirrors the signed receipt
                exposed in response headers.
              </p>
              <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "id": "evt_abc123",
  "type": "usage.receipt.created",
  "created": 1724551002,
  "data": {
    "request_id": "uuid",
    "customer_id": "acct_123",
    "provider": "0xProviderAddr",
    "model_tier": "Small",
    "prompt_tokens": 412,
    "output_tokens": 1024,
    "unit_prices": { "Cin": ${unitPrices.Cin.toFixed(2)}, "Cout": ${unitPrices.Cout.toFixed(2)} },
    "ts_start": 1724551001,
    "ts_end": 1724551002,
    "status": "ok",
    "receipt_hash": "0x2f3c...",
    "gateway_signature": "0x..."
  }
}`}</pre>
            </div>

            {/* usage.batch.finalized */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                usage.batch.finalized
              </div>
              <p className="mt-1 text-neutral-300">
                Either an array of receipts or a link to a compressed NDJSON
                export (signed URL).
              </p>
              <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "id": "evt_batch_001",
  "type": "usage.batch.finalized",
  "created": 1724554602,
  "data": {
    "window_start": 1724551000,
    "window_end": 1724554600,
    "count": 987,
    "export_url": "https://files.gpynet.com/exports/evt_batch_001.ndjson.gz",
    "sha256": "3c6e0b8a9c..."
  }
}`}</pre>
            </div>

            {/* payouts.epoch.posted */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                payouts.epoch.posted
              </div>
              <p className="mt-1 text-neutral-300">
                Signals weekly Merkle root availability for claims (on-chain).
              </p>
              <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "id": "evt_epoch_121",
  "type": "payouts.epoch.posted",
  "created": 1725155800,
  "data": {
    "epoch": 121,
    "merkle_root": "0xroot",
    "rho_usd_per_gpy": "0.50",
    "rho_change_clamped": true,
    "total_gpy": "1234567.89",
    "claim_window_ends": 1727747800
  }
}`}</pre>
            </div>

            {/* payouts.claim.succeeded */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm uppercase tracking-wide text-neutral-400">
                payouts.claim.succeeded
              </div>
              <p className="mt-1 text-neutral-300">
                Provider address successfully claimed GPY for an epoch.
              </p>
              <pre className="mt-3 overflow-x-auto text-sm leading-6 text-neutral-200">{`{
  "id": "evt_claim_ok",
  "type": "payouts.claim.succeeded",
  "created": 1725160000,
  "data": {
    "epoch": 121,
    "provider": "0xProviderAddr",
    "amountWei": "246900000000000000000",
    "tx_hash": "0xTx...",
    "chain_id": 42161
  }
}`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* RETRIES & RESPONSES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">Retries & responses</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              <span className="font-medium">Ack with 2xx</span> within 10s. Any
              non-2xx or timeout triggers a retry.
            </li>
            <li>
              Exponential backoff: ~30s → 2m → 10m → 30m (max 4 attempts). You
              can request redelivery in the dashboard.
            </li>
            <li>
              Events are idempotent by{" "}
              <span className="font-mono">X-GPY-Webhook-Id</span>; dedupe on
              your side.
            </li>
            <li>
              Return 4xx only when the payload is permanently invalid at your
              endpoint.
            </li>
          </ul>
        </div>
      </section>

      {/* SECURITY BEST PRACTICES */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-2xl font-semibold">Security & best practices</h2>
          <ul className="mt-2 list-disc pl-5 text-neutral-300">
            <li>
              Verify HMAC before processing; reject stale timestamps (&gt;5&nbsp;minutes).
            </li>
            <li>Respond fast (2xx), then hand off to a queue/worker.</li>
            <li>
              Rotate <span className="font-mono">WEBHOOK_SECRET</span> via
              dashboard; overlap old/new for zero-downtime rotation.
            </li>
            <li>
              Prefer an allowlist + HTTPS; never hardcode secrets in client
              apps.
            </li>
          </ul>
        </div>
      </section>

      {/* NAV */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-5xl flex flex-wrap gap-3">
          <a
            href="/docs/api-reference/headers"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Back: Request headers
          </a>
          <a
            href="/docs/api-reference/errors"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            Errors
          </a>
          <a
            href="/docs/api-reference"
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm hover:bg-neutral-900/50"
          >
            API Index
          </a>
        </div>
      </section>
    </main>
  );
}
