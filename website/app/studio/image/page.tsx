"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import {
  estimate,
  createJob,
  connectEvents,
  getUploadUrl,
  putToSignedUrl,
  validateImageFile,
  insufficientCredits,
  type StudioJobSpec,
} from "@/lib/studio";

export default function StudioImagePage() {
  const [mode, setMode] = useState<"txt2img" | "img2img">("txt2img");
  const [prompt, setPrompt] = useState("");
  const [strength, setStrength] = useState(0.6);
  const [initImg, setInitImg] = useState<string | null>(null);
  const initFileRef = useRef<File | null>(null);

  const [credits, setCredits] = useState<number | null>(null);
  const [estWu, setEstWu] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("idle");
  const [pct, setPct] = useState<number>(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<ReturnType<typeof connectEvents> | null>(null);

  useEffect(() => {
    // Load credits balance via website API
    let aborted = false;
    fetch("/api/billing/summary", { cache: "no-store" })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => { if (!aborted) setCredits(typeof d.credits === "number" ? d.credits : null); })
      .catch(() => {});
    return () => { aborted = true; };
  }, []);

  // Re-estimate on mode/prompt changes for now (prompt doesn't affect WU but harmless)
  useEffect(() => {
    const spec: StudioJobSpec = { kind: "image.generate", model: "sdxl-1.0", width: 1024, height: 1024, steps: 30 };
    estimate(spec).then((r) => setEstWu(r.ok ? r.data?.wu_estimate ?? null : null));
  }, [mode, prompt]);

  function onUpload(file: File) {
    const v = validateImageFile(file);
    if (!v.ok) { alert(v.reason); return; }
    initFileRef.current = file;
    setInitImg(URL.createObjectURL(file));
  }

  async function launch() {
    setError(null);
    setPreviewUrl(null);
    setPct(0);
    setStatus("queued");
    // Create job
    const spec: StudioJobSpec = { kind: "image.generate", model: "sdxl-1.0", width: 1024, height: 1024, steps: 30 };
    const r = await createJob(spec);
    if (!r.ok || !r.data) { setStatus("errored"); setError(r.error?.message || "Failed to create job"); return; }
    const id = r.data.job_id;
    setJobId(id);

    // Upload input if img2img mode
    if (mode === "img2img" && initFileRef.current) {
      try {
        const file = initFileRef.current;
        const sha = await sha256HexBrowser(file);
        const up = await getUploadUrl({ job_id: id, kind: "input", content_type: file.type || "application/octet-stream", size_hint: file.size, sha256: sha });
        if (!up.ok || !up.data) throw new Error("upload-url failed");
        await putToSignedUrl(up.data.url, { ...up.data.headers, "content-type": file.type || "application/octet-stream" }, file);
      } catch (e: any) {
        console.warn("input upload failed", e);
      }
    }

    // Subscribe to SSE
    esRef.current?.close();
    esRef.current = connectEvents(id, {
      onStatus: async (ev) => {
        setStatus(ev.status.toLowerCase());
        if (ev.status === "FAILED") {
          try {
            const r = await fetch(`/api/studio/jobs/${id}`, { cache: "no-store" });
            if (r.ok) {
              const j = await r.json();
              setError(j?.error || null);
            }
          } catch {}
        }
        if (ev.status === "COMPLETED" || ev.status === "FAILED" || ev.status === "CANCELED") {
          // Close stream once terminal
          esRef.current?.close();
        }
      },
      onProgress: (ev) => {
        if (typeof ev.pct === "number") setPct(Math.max(0, Math.min(100, ev.pct)));
        if (ev.preview) setPreviewUrl(ev.preview);
      },
    });
  }

  async function cancel() {
    if (!jobId) return;
    await fetch(`/api/studio/jobs/${jobId}`, { method: "DELETE" });
    esRef.current?.close();
    setStatus("canceled");
  }

  const disabled = insufficientCredits(credits, estWu);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", image: "Image" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Image</h1>
            <div className="flex items-center gap-3 text-sm">
              <div className="text-neutral-400">Credits</div>
              <span className="rounded-md bg-neutral-100/5 px-2 py-0.5 font-mono">{credits == null ? "—" : credits.toFixed(2)}</span>
              <Link href="/dashboard/billing/credits" className="text-neutral-400 underline">Buy credits</Link>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="flex gap-2 text-sm">
                <button onClick={() => setMode("txt2img")} className={tabCls(mode === "txt2img")}>Text→Image</button>
                <button onClick={() => setMode("img2img")} className={tabCls(mode === "img2img")}>Image→Image</button>
              </div>

              <label className="mt-3 block text-sm text-neutral-300">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm" placeholder="Describe what you want…" />

              {mode === "img2img" && (
                <>
                  <div className="mt-3 text-sm text-neutral-300">Reference image</div>
                  <div className="mt-1 rounded-lg border border-dashed border-neutral-700 p-4 text-sm text-neutral-400">
                    <input onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} type="file" accept="image/*" />
                    {initImg && <img alt="" src={initImg} className="mt-3 max-h-48 rounded-lg object-contain" />}
                  </div>
                  <label className="mt-3 block text-sm text-neutral-300">Strength ({strength})</label>
                  <input type="range" min={0} max={1} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} className="mt-1 w-full" />
                </>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button onClick={launch} disabled={disabled || status === "running" || status === "queued"} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">
                  {status === "running" || status === "queued" ? "Running…" : "Generate"}
                </button>
                {(status === "running" || status === "queued") && (
                  <button onClick={cancel} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Cancel</button>
                )}
                <div className="text-xs text-neutral-400">Est. credits: <span className="font-mono">{estWu?.toFixed(2) ?? "—"}</span></div>
                {disabled && <div className="text-xs text-red-300">Insufficient credits</div>}
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-square w-full overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
                {previewUrl ? (
                  <img alt="preview" src={previewUrl} className="h-full w-full object-cover" />
                ) : (
                  <div className="h-full w-full" />
                )}
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
                <div className="h-full bg-neutral-300/40" style={{ width: `${pct}%` }} />
              </div>
              {status === "failed" && error === "blocked_by_moderation" && (
                <div className="mt-3 rounded-md border border-red-900/60 bg-red-900/20 px-3 py-2 text-xs text-red-200">
                  Output blocked by moderation. Credits refunded.
                </div>
              )}
              {previewUrl && (
                <a href={previewUrl} target="_blank" className="mt-3 inline-block rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Download preview</a>
              )}
              <p className="mt-2 text-xs text-neutral-500">Progress streams via SSE. Final assets appear in Vault.</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function tabCls(active: boolean) {
  return [
    "rounded-md px-3 py-1.5",
    active ? "bg-neutral-800 text-white" : "text-neutral-300 hover:bg-neutral-900",
  ].join(" ");
}

async function sha256HexBrowser(file: Blob) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const bytes = Array.from(new Uint8Array(digest));
  return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
}
