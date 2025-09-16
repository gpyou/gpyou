"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { estimate, createJob, connectEvents, getUploadUrl, putToSignedUrl, validateImageFile, insufficientCredits, type StudioJobSpec } from "@/lib/studio";

export default function InpaintPage() {
  const [img, setImg] = useState<string | null>(null);
  const [mask, setMask] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<File | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [estWu, setEstWu] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("idle");
  const [pct, setPct] = useState<number>(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const esRef = useRef<ReturnType<typeof connectEvents> | null>(null);

  function onUpload(file: File) {
    const v = validateImageFile(file);
    if (!v.ok) { alert(v.reason); return; }
    fileRef.current = file;
    setImg(URL.createObjectURL(file));
  }

  function fakeMask() {
    // TODO: draw on canvas; export PNG as mask
    setMask("/placeholder-mask.png");
  }

  useEffect(() => {
    fetch("/api/billing/summary", { cache: "no-store" })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => setCredits(typeof d.credits === "number" ? d.credits : null))
      .catch(() => {});
    const spec: StudioJobSpec = { kind: "image.generate", model: "sdxl-1.0", width: 1024, height: 1024, steps: 26 };
    estimate(spec).then((r) => setEstWu(r.ok ? r.data?.wu_estimate ?? null : null));
  }, []);

  async function launch() {
    if (!fileRef.current) { alert("Upload an image first"); return; }
    setStatus("queued"); setPreviewUrl(null); setPct(0);
    const spec: StudioJobSpec = { kind: "image.generate", model: "sdxl-1.0", width: 1024, height: 1024, steps: 26 };
    const r = await createJob(spec);
    if (!r.ok || !r.data) { setStatus("errored"); return; }
    const id = r.data.job_id; setJobId(id);
    // Upload base image (and optionally mask later)
    try {
      const f = fileRef.current!;
      const up = await getUploadUrl({ job_id: id, kind: "input", content_type: f.type || "application/octet-stream", size_hint: f.size });
      if (up.ok && up.data) await putToSignedUrl(up.data.url, { ...up.data.headers, "content-type": f.type || "application/octet-stream" }, f);
    } catch {}
    esRef.current?.close();
    esRef.current = connectEvents(id, { onStatus: (ev) => setStatus(ev.status.toLowerCase()), onProgress: (ev) => { if (typeof ev.pct === "number") setPct(ev.pct); if (ev.preview) setPreviewUrl(ev.preview); } });
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", image: "Image", inpaint: "Inpaint" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Inpaint</h1>
            <div className="flex items-center gap-3 text-sm">
              <div className="text-neutral-400">Credits</div>
              <span className="rounded-md bg-neutral-100/5 px-2 py-0.5 font-mono">{credits == null ? "—" : credits.toFixed(2)}</span>
              <Link href="/dashboard/billing/credits" className="text-neutral-400 underline">Buy credits</Link>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-300">Upload an image</div>
              <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} className="mt-2 text-sm" />
              {img && <img alt="" src={img} className="mt-3 max-h-64 rounded-lg object-contain" />}

              <div className="mt-4 text-sm text-neutral-300">Paint a mask</div>
              <canvas ref={canvasRef} className="mt-2 h-64 w-full rounded-lg border border-neutral-800 bg-neutral-950" />
              <button onClick={fakeMask} className="mt-2 rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-900">Finish mask</button>

              <div className="mt-3">
                <label className="text-sm text-neutral-300">Prompt</label>
                <input className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" placeholder="Describe the fix…" />
              </div>

              <div className="mt-3 flex items-center gap-3">
                <button onClick={launch} disabled={insufficientCredits(credits, estWu) || status === "running" || status === "queued"} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">{status === "running" || status === "queued" ? "Running…" : "Generate"}</button>
                <div className="text-xs text-neutral-400">Est. credits: <span className="font-mono">{estWu?.toFixed(2) ?? "—"}</span></div>
                {insufficientCredits(credits, estWu) && <div className="text-xs text-red-300">Insufficient credits</div>}
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-square w-full overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
                {previewUrl ? <img alt="preview" src={previewUrl} className="h-full w-full object-cover" /> : <div className="h-full w-full" />}
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-900"><div className="h-full bg-neutral-300/40" style={{ width: `${pct}%` }} /></div>
              {mask && <p className="mt-2 text-xs text-neutral-500">Mask prepared. Inputs/outputs go via signed URLs.</p>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
