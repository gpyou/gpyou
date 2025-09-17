// app/(admin)/admin/merkle/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { getFromLS, setToLS, GATEWAY_BASE } from "@/lib/env";

const FALLBACK_GATEWAY = GATEWAY_BASE || "http://127.0.0.1:8787";

type ManifestCounts = { accounts: number; receipts: number; quarantined: number };
type ManifestTotals = { gross: string; quarantined: string; net: string };
type Manifest = {
  epochId: string;
  merkleRoot: string;
  algo: string;
  leaf: string;
  from: string;
  to: string;
  generatedAt: string;
  generatorVersion: string;
  counts: ManifestCounts;
  totalsWei: ManifestTotals;
  proofsBaseURI: string;
};

type ArtifactLink = {
  canonical: string;
  signed: string;
  bucket: string;
  key: string;
  sha256?: string;
  bytes?: number;
};

type SummaryData = {
  epoch_id?: string;
  merkle_root?: string;
  submitter?: string;
  signature?: string;
  sha256: Record<string, string>;
};

type ProofsDescriptor = {
  canonical_base: string;
  manifest_base_uri: string;
  bucket: string;
  key_prefix: string;
};

type EpochContract = {
  epoch: number;
  root: string;
  manifest: Manifest;
  summary: SummaryData;
  artifacts: Record<string, ArtifactLink>;
  proofs: ProofsDescriptor;
};

function sanitizeBaseUrl(input: string) {
  return input.trim().replace(/\/$/, "");
}

function formatBytes(bytes?: number) {
  if (!bytes && bytes !== 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export default function AdminMerklePage() {
  const [gateway, setGateway] = useState<string>(FALLBACK_GATEWAY);
  const [apiKey, setApiKey] = useState<string>("");
  const [epochInput, setEpochInput] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contract, setContract] = useState<EpochContract | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const storedGateway = getFromLS<string>("admin.gateway");
    const storedApiKey = getFromLS<string>("admin.apiKey");
    const storedEpoch = getFromLS<string>("admin.epochs.current");
    if (storedGateway) setGateway(sanitizeBaseUrl(storedGateway));
    else if (FALLBACK_GATEWAY) setGateway(sanitizeBaseUrl(FALLBACK_GATEWAY));
    if (storedApiKey) setApiKey(storedApiKey);
    if (storedEpoch) setEpochInput(String(storedEpoch));
  }, []);

  const manifestMismatch = useMemo(() => {
    if (!contract) return false;
    const summaryRoot = contract.summary.merkle_root?.toLowerCase() || "";
    return summaryRoot !== "" && summaryRoot !== contract.root.toLowerCase();
  }, [contract]);

  async function loadEpoch(targetEpoch?: number) {
    setError(null);
    setContract(null);
    let epochNumber: number;
    if (typeof targetEpoch === "number") {
      epochNumber = targetEpoch;
    } else {
      const parsed = Number.parseInt(epochInput.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setError("Enter a valid epoch number (non-negative integer).");
        return;
      }
      epochNumber = parsed;
    }
    const base = sanitizeBaseUrl(gateway || FALLBACK_GATEWAY);
    if (!base) {
      setError("Set a Gateway base URL first.");
      return;
    }

    setLoading(true);
    try {
      const url = `${base}/admin/epochs/${epochNumber}`;
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (apiKey.trim()) {
        headers["Authorization"] = `Bearer ${apiKey.trim()}`;
      }
      const res = await fetch(url, {
        method: "GET",
        headers,
        credentials: "include",
      });
      if (!res.ok) {
        let msg = `${res.status} ${res.statusText}`;
        try {
          const body = await res.json();
          if (body?.error) msg = body.error;
        } catch {
          const text = await res.text().catch(() => "");
          if (text) msg = text;
        }
        throw new Error(msg);
      }
      const data = (await res.json()) as EpochContract;
      setContract(data);
      setToLS("admin.gateway", base);
      if (apiKey.trim()) setToLS("admin.apiKey", apiKey.trim());
      setToLS("admin.epochs.current", epochNumber);
      setEpochInput(String(epochNumber));
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  function saveSettings() {
    const base = sanitizeBaseUrl(gateway);
    setGateway(base);
    setToLS("admin.gateway", base);
    setToLS("admin.apiKey", apiKey.trim());
    alert("Saved settings.");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Epochs</h1>
          <p className="mt-2 text-sm text-neutral-400">Query the Gateway for Merkle epoch artifacts and verified download URLs.</p>

          <div className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-3">
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Gateway base URL</div>
              <input
                value={gateway}
                onChange={(e) => setGateway(e.target.value)}
                placeholder="http://127.0.0.1:8787"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Admin / API key</div>
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk_live_... or dev override"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Epoch number</div>
              <input
                value={epochInput}
                onChange={(e) => setEpochInput(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="42"
                inputMode="numeric"
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={saveSettings}
              className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10"
            >
              Save
            </button>
            <button
              disabled={loading}
              onClick={() => loadEpoch()}
              className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10 disabled:opacity-60"
            >
              {loading ? "Loading…" : "Load epoch"}
            </button>
          </div>

          {error && <div className="mt-3 rounded-lg border border-red-700 bg-red-900/20 px-3 py-2 text-sm text-red-200">{error}</div>}

          {contract && (
            <div className="mt-8 space-y-6">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-sm text-neutral-400">Epoch</div>
                <div className="mt-1 text-2xl font-semibold text-neutral-100">{contract.epoch}</div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                  <div>
                    <div className="text-neutral-400">Merkle root</div>
                    <div className="break-all font-mono text-xs text-neutral-200">{contract.root}</div>
                    {manifestMismatch && (
                      <div className="mt-1 text-xs text-amber-400">Summary merkleRoot does not match manifest/root.txt.</div>
                    )}
                  </div>
                  <div>
                    <div className="text-neutral-400">Accounts</div>
                    <div className="font-mono text-sm text-neutral-200">{contract.manifest.counts.accounts.toLocaleString()}</div>
                  </div>
                  <div>
                    <div className="text-neutral-400">Receipts</div>
                    <div className="font-mono text-sm text-neutral-200">{contract.manifest.counts.receipts.toLocaleString()}</div>
                  </div>
                  <div>
                    <div className="text-neutral-400">Net wei</div>
                    <div className="font-mono text-xs text-neutral-200">{contract.manifest.totalsWei.net}</div>
                  </div>
                </div>
                <div className="mt-4 text-xs text-neutral-400">
                  Window: {contract.manifest.from} → {contract.manifest.to} • Generator {contract.manifest.generatorVersion}
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-neutral-200">Artifacts</h2>
                  <span className="text-xs text-neutral-400">Signed URLs expire per Gateway config.</span>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
                    <thead className="bg-neutral-900/60 text-left text-neutral-300">
                      <tr>
                        <th className="px-3 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">Canonical</th>
                        <th className="px-3 py-2 font-medium">Signed</th>
                        <th className="px-3 py-2 font-medium">SHA-256</th>
                        <th className="px-3 py-2 font-medium">Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(contract.artifacts)
                        .sort((a, b) => a[0].localeCompare(b[0]))
                        .map(([name, artifact]) => (
                          <tr key={name} className="border-t border-neutral-800">
                            <td className="px-3 py-2 capitalize">{name}</td>
                            <td className="px-3 py-2">
                              <a href={artifact.canonical} target="_blank" rel="noreferrer" className="text-sm text-cyan-300 hover:text-cyan-200">
                                {artifact.bucket}/{artifact.key}
                              </a>
                            </td>
                            <td className="px-3 py-2">
                              <a href={artifact.signed} target="_blank" rel="noreferrer" className="text-sm text-emerald-300 hover:text-emerald-200">
                                Signed URL
                              </a>
                            </td>
                            <td className="px-3 py-2 font-mono text-xs text-neutral-300">{artifact.sha256 || "—"}</td>
                            <td className="px-3 py-2 text-neutral-300">{formatBytes(artifact.bytes)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                  <h2 className="text-base font-semibold text-neutral-200">Manifest JSON</h2>
                  <pre className="mt-3 max-h-80 overflow-auto rounded-lg border border-neutral-800 bg-black/40 p-3 text-xs text-neutral-200">
                    {JSON.stringify(contract.manifest, null, 2)}
                  </pre>
                </div>
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                  <h2 className="text-base font-semibold text-neutral-200">Summary</h2>
                  <div className="text-sm text-neutral-300">
                    <div>Epoch ID: {contract.summary.epoch_id || "—"}</div>
                    <div>Submitter: <span className="break-all font-mono text-xs text-neutral-200">{contract.summary.submitter || "—"}</span></div>
                    <div>Signature: <span className="break-all font-mono text-xs text-neutral-200">{contract.summary.signature || "—"}</span></div>
                  </div>
                  <h3 className="mt-4 text-sm font-medium text-neutral-200">SHA-256</h3>
                  <div className="mt-2 space-y-1 text-xs text-neutral-300">
                    {Object.entries(contract.summary.sha256 ?? {}).map(([file, sha]) => (
                      <div key={file} className="font-mono break-all">{file}: {sha}</div>
                    ))}
                    {Object.keys(contract.summary.sha256 ?? {}).length === 0 && <div className="text-neutral-500">No hashes recorded.</div>}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 text-sm text-neutral-300">
                <h2 className="text-base font-semibold text-neutral-200">Proofs Directory</h2>
                <div className="mt-2 font-mono text-xs text-neutral-200">Bucket: {contract.proofs.bucket}</div>
                <div className="mt-1 font-mono text-xs text-neutral-200">Key prefix: {contract.proofs.key_prefix}</div>
                <div className="mt-2">Canonical base: <a href={contract.proofs.canonical_base} target="_blank" rel="noreferrer" className="text-cyan-300 hover:text-cyan-200">{contract.proofs.canonical_base}</a></div>
                <div className="mt-1">Manifest base URI: <span className="break-all font-mono text-xs text-neutral-200">{contract.proofs.manifest_base_uri}</span></div>
                <div className="mt-2 text-xs text-neutral-500">Fetch individual proof files by appending <code className="font-mono">/&lt;account&gt;.json</code> to the canonical base or using the signed URLs above.</div>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
