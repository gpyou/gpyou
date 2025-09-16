"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { estimate, createJob, connectEvents, insufficientCredits, type StudioJobSpec } from "@/lib/studio";

export default function StudioVideoPage() {
  const [prompt, setPrompt] = useState("");
  const [w, setW] = useState(768);
  const [h, setH] = useState(432);
  const [frames, setFrames] = useState(48);
  const [fps, setFps] = useState(12);

  const [credits, setCredits] = useState<number | null>(null);
  const [estWu, setEstWu] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("idle");
  const [pct, setPct] = useState<number>(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const esRef = useRef<ReturnType<typeof connectEvents> | null>(null);

  useEffect(() => {
    fetch("/api/billing/summary", { cache: "no-store" })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => setCredits(typeof d.credits === "number" ? d.credits : null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const spec: StudioJobSpec = { kind: "video.generate", model: "svd-xt-1.1", width: w, height: h, steps: 0 };
    estimate(spec).then((r) => setEstWu(r.ok ? r.data?.wu_estimate ?? null : null));
  }, [w, h, frames, fps]);

  async function launch() {
    setStatus("queued"); setPct(0); setPreviewUrl(null);
    const spec: StudioJobSpec = { kind: "video.generate", model: "svd-xt-1.1", width: w, height: h, steps: 0 };
    const r = await createJob(spec);
    if (!r.ok || !r.data) { setStatus("errored"); return; }
    const id = r.data.job_id; setJobId(id);
    esRef.current?.close();
    esRef.current = connectEvents(id, { onStatus: (ev) => setStatus(ev.status.toLowerCase()), onProgress: (ev) => { if (typeof ev.pct === "number") setPct(ev.pct); if (ev.preview) setPreviewUrl(ev.preview); } });
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", video: "Video" }} />
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">Short video</h1>
            <div className="flex items-center gap-3 text-sm">
              <div className="text-neutral-400">Credits</div>
              <span className="rounded-md bg-neutral-100/5 px-2 py-0.5 font-mono">{credits == null ? "—" : credits.toFixed(2)}</span>
              <Link href="/dashboard/billing/credits" className="text-neutral-400 underline">Buy credits</Link>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <label className="text-sm text-neutral-300">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm" placeholder="Describe the shot…" />
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <Num label="W" value={w} set={setW} />
                <Num label="H" value={h} set={setH} />
                <Num label="Frames" value={frames} set={setFrames} />
                <Num label="FPS" value={fps} set={setFps} />
              </div>
              <div className="mt-3 text-sm text-neutral-400">Est. credits: <span className="font-mono">{estWu?.toFixed(2) ?? "—"}</span></div>
              <div className="mt-3 flex gap-2">
                <button onClick={launch} disabled={insufficientCredits(credits, estWu) || status === "running" || status === "queued"} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">{status === "running" || status === "queued" ? "Running…" : "Generate"}</button>
              </div>
              <p className="mt-2 text-xs text-neutral-500">Segments may interleave for fairness; previews stream progressively. </p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm font-medium text-neutral-200">Output</div>
              <div className="mt-2 aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
                {previewUrl ? (
                  <video src={previewUrl} controls className="h-full w-full" />
                ) : (
                  <div className="h-full w-full" />
                )}
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-900"><div className="h-full bg-neutral-300/40" style={{ width: `${pct}%` }} /></div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Num({ label, value, set }: { label: string; value: number; set: (n: number) => void }) {
  return (
    <label className="block">
      <div className="text-sm text-neutral-300">{label}</div>
      <input type="number" value={value} onChange={(e) => set(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
    </label>
  );
}
