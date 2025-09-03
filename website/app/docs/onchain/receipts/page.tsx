export default function ReceiptsDocs() {
  return (
    <main className="min-h-screen bg-neutral-50 text-neutral-900">
      <section className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-semibold tracking-tight">Signed Receipts (EIP-712)</h1>
        <p className="mt-3 text-neutral-600">
          GPYou Gateway signs finalized usage receipts using EIP-712 (secp256k1 + keccak). This is the
          canonical, public verification scheme. HMAC headers remain for internal ops/debugging.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Response Headers</h2>
        <ul className="mt-2 list-disc pl-6 text-sm text-neutral-700">
          <li><code>GPY-Signature</code>: <code>eip712:&lt;kid&gt;:0x&lt;signature&gt;</code> (65-byte r|s|v)</li>
          <li><code>GPY-Signer</code>: <code>0x&lt;address&gt;</code> (EOA v1)</li>
          <li><code>GPY-MAC</code>: <code>hmac-sha256:&lt;kid&gt;:&lt;base64url&gt;</code> (optional, internal)</li>
        </ul>

        <h2 className="mt-8 text-xl font-semibold">Typed Data</h2>
        <pre className="mt-2 rounded bg-neutral-100 p-3 text-xs text-neutral-800">
{`domain = { name: "GPYou Receipts", version: "1" }
types = {
  GPYReceipt: [
    { name: "receiptId",  type: "bytes32" },
    { name: "projectId",  type: "bytes32" },
    { name: "provider",   type: "bytes20" },
    { name: "modelHash",  type: "bytes32" },
    { name: "usage",      type: "uint256" },
    { name: "startedAt",  type: "uint64"  },
    { name: "finishedAt", type: "uint64"  },
    { name: "bodyHash",   type: "bytes32" },
    { name: "epoch",      type: "uint32"  },
    { name: "kid",        type: "uint16"  }
  ]
}`}
        </pre>

        <h2 className="mt-8 text-xl font-semibold">Verify (TypeScript)</h2>
        <pre className="mt-2 rounded bg-neutral-100 p-3 text-xs text-neutral-800 overflow-x-auto">
{`import { verifyTypedData } from 'viem'
const domain = { name: 'GPYou Receipts', version: '1' }
const types = { GPYReceipt: [ /* as above */ ] }
const ok = await verifyTypedData({ address: signer, domain, types, primaryType: 'GPYReceipt', message, signature })`}
        </pre>

        <p className="mt-4 text-sm text-neutral-600">
          Discover active signer addresses at <code>/.well-known/gpy-signers.json</code>.
        </p>
      </section>
    </main>
  );
}

