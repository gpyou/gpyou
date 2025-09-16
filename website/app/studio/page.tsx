"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Workload = "image.generate" | "image.inpaint" | "image.upscale" | "video.generate";
type ModelId = "sdxl-1.0" | "flux-1.1" | "svd-xt-1.1" | "upscale-4x-ultrasharp";

type Preset = {
  id: string;
  name: string;
  workload: Workload;
  model: ModelId;
  desc: string;
  defaults: Partial<JobSpec>;
};
type JobSpec = {
  kind: Workload;
  model: ModelId;
  width?: number;
  height?: number;
  steps?: number;
  frames?: number;
  fps?: number;
  guidance?: number;
  sampler?: "euler" | "euler_a" | "dpmpp_2m" | "dpmpp_sde" | "tcd";
  seed?: number | "random";
  prompt?: string;
  negative_prompt?: string;
  max_credits?: number;
};

type Run = {
  id: string;
  status: "idle" | "queued" | "running" | "completed" | "errored" | "canceled";
  pct: number;
  previewUrl?: string;
  outputUrl?: string;
  err?: string;
  credits?: number;
};

const PRESETS: Preset[] = [
  {
    id: "photoreal",
    name: "Photoreal",
    workload: "image.generate",
    model: "sdxl-1.0",
    desc: "1024², 30 steps. General purpose photorealistic.",
    defaults: { width: 1024, height: 1024, steps: 30, guidance: 5, sampler: "dpmpp_2m" },
  },
  {
    id: "flux-creative",
    name: "Flux Creative",
    workload: "image.generate",
    model: "flux-1.1",
    desc: "768², 28 steps. Stylized visuals.",
    defaults: { width: 768, height: 768, steps: 28, guidance: 4.5, sampler: "dpmpp_sde" },
  },
  {
    id: "inpaint",
    name: "Inpaint",
    workload: "image.inpaint",
    model: "sdxl-1.0",
    desc: "Mask parts of an image and regenerate.",
    defaults: { width: 1024, height: 1024, steps: 26, guidance: 5 },
  },
  {
    id: "upscale-4x",
    name: "Upscale 4×",
    workload: "image.upscale",
    model: "upscale-4x-ultrasharp",
    desc: "Edge-preserving 4× upscaler.",
    defaults: { width: 0, height: 0, steps: 0 },
  },
  {
    id: "svd-quick",
    name: "Short Video",
    workload: "video.generate",
    model: "svd-xt-1.1",
    desc: "~2–4 sec clip, fast preview.",
    defaults: { width: 768, height: 432, frames: 48, fps: 12, steps: 0 },
  },
];

// Model coefficients & clamps (from Studio architecture v0)
const MODEL_COEFF: Record<ModelId, number> = {
  "sdxl-1.0": 1.0,
  "flux-1.1": 1.2,
  "svd-xt-1.1": 1.6,
  "upscale-4x-ultrasharp": 0.4,
};
const MIN_WU = 6; // credits min per job
const MAX_WU = 10_000;

function wuForSpec(spec: JobSpec): number {
  const { kind, width = 1024, height = 1024, steps = 30, frames = 0 } = spec;
  const coeff = MODEL_COEFF[spec.model] ?? 1.0;
  const pixelsMP = (width * height) / 1_000_000;
  const base = kind === "video.generate" ? (frames || 48) * pixelsMP : steps * pixelsMP;
  const wu = Math.max(MIN_WU, base * coeff);
  return Math.min(wu, MAX_WU);
}

function latencyHintMs(spec: JobSpec): number {
  // Super rough client-side hint; real one should come from /v1/billing/estimate with SLO/region data.
  const wu = wuForSpec(spec);
  if (spec.kind === "video.generate") return Math.round(15000 + wu * 120); // ms
  return Math.round(3000 + wu * 80);
}

export default function StudioAppPage() {
  const [creditBalance, setCreditBalance] = useState<number>(120.0); // TODO: GET /v1/billing/balance
  const [presetId, setPresetId] = useState<string>(PRESETS[0].id);
  const activePreset = useMemo(() => PRESETS.find((p) => p.id === presetId)!, [presetId]);

  const [spec, setSpec] = useState<JobSpec>({
    kind: activePreset.workload,
    model: activePreset.model,
    ...activePreset.defaults,
    prompt: "",
    negative_prompt: "",
    seed: "random",
  });

  useEffect(() => {
    setSpec((s) => ({
      ...s,
      kind: activePreset.workload,
      model: activePreset.model,
      ...activePreset.defaults,
    }));
  }, [activePreset]);

  const estCredits = useMemo(() => wuForSpec(spec), [spec]);
  const estLatency = useMemo(() => latencyHintMs(spec), [spec]);

  const [run, setRun] = useState<Run>({ id: "", status: "idle", pct: 0 });

  function update<K extends keyof JobSpec>(k: K, v: JobSpec[K]) {
    setSpec((s) => ({ ...s, [k]: v }));
  }

  async function generate() {
    // Guard: sufficient credits
    if (estCredits > creditBalance) {
      alert("Not enough credits. Please top up in Billing.");
      return;
    }

    // TODO: POST /v1/studio/jobs  (server validates + enqueues)
    setRun({ id: "run_" + Math.random().toString(36).slice(2, 8), status: "queued", pct: 0 });

    // TODO: Stream progress via SSE/WebSocket:
    // GET /v1/studio/jobs/:id/stream  → { pct, preview_url? }
    let pct = 0;
    const timer = setInterval(() => {
      pct = Math.min(100, pct + Math.random() * 18);
      setRun((r) => ({ ...r, status: pct >= 100 ? "completed" : "running", pct, previewUrl: "/placeholder.png" }));
      if (pct >= 100) {
        clearInterval(timer);
        // TODO: result: GET /v1/studio/jobs/:id/result → signed URLs + receipt
        const blocked = false; // set true to simulate moderation block
        if (blocked) {
          setRun((r) => ({ ...r, status: "errored", err: "blocked_by_moderation", credits: 0 }));
        } else {
          setRun((r) => ({ ...r, outputUrl: "/placeholder.png", credits: estCredits }));
          setCreditBalance((c) => Math.max(0, c - estCredits));
        }
      }
    }, 350);
  }

  function cancel() {
    // TODO: POST /v1/studio/jobs/:id/cancel
    setRun((r) => ({ ...r, status: "canceled" }));
  }

  function saveToVault() {
    // TODO: POST /v1/vault/assets  with signed URL
    alert("Saved to Vault (mock).");
  }

  function publishToGallery() {
    // TODO: POST /v1/gallery/assets  (watermark enabled on server)
    alert("Published to Gallery (mock).");
  }

  const w = spec.width ?? 1024;
  const h = spec.height ?? 1024;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-5 md:py-8">
        <div className="mx-auto max-w-7xl">
          <Breadcrumbs overrides={{ studio: "Studio" }} />
          {/* Top bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex items-center gap-3">
              <span className="text-sm text-neutral-400">Credits</span>
              <span className="rounded-lg bg-neutral-100/5 px-2 py-1 font-mono text-sm">{creditBalance.toFixed(2)}</span>
              <span className="text-sm text-neutral-500">•</span>
              <span className="text-sm text-neutral-400">Region</span>
              <select className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-sm">
                <option>Auto</option>
                <option>US East</option>
                <option>US West</option>
                <option>EU West</option>
              </select>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Link href="/dashboard/billing/credits" className="rounded-md border border-neutral-700 px-3 py-1.5 hover:bg-neutral-900">Buy credits</Link>
              <Link href="/dashboard/receipts" className="rounded-md border border-neutral-700 px-3 py-1.5 hover:bg-neutral-900">Receipts</Link>
              <Link href="/studio/vault" className="rounded-md border border-neutral-700 px-3 py-1.5 hover:bg-neutral-900">Vault</Link>
            </div>
          </div>

          {/* Main grid */}
          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)_minmax(300px,360px)]">
            {run.status === "errored" && run.err === "blocked_by_moderation" && (
              <div className="col-span-full rounded-xl border border-red-900/60 bg-red-900/20 px-4 py-3 text-sm text-red-200">
                This output was blocked by safety policy. Any reserved credits have been refunded.
              </div>
            )}
            {/* Left rail: presets */}
            <aside className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="px-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Presets</div>
              <ul className="mt-2 space-y-1">
                {PRESETS.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => setPresetId(p.id)}
                      className={[
                        "w-full rounded-lg px-3 py-2 text-left text-sm",
                        p.id === presetId ? "bg-neutral-800/60 text-white" : "text-neutral-300 hover:bg-neutral-900",
                      ].join(" ")}
                    >
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-neutral-400">{p.desc}</div>
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-4 border-t border-neutral-800 pt-3">
                <div className="px-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Shortcuts</div>
                <div className="mt-1 grid gap-1">
                  <Link href="/studio/image" className="rounded-md px-2 py-1.5 text-sm text-neutral-300 hover:bg-neutral-900">Image</Link>
                  <Link href="/studio/image/inpaint" className="rounded-md px-2 py-1.5 text-sm text-neutral-300 hover:bg-neutral-900">Inpaint</Link>
                  <Link href="/studio/image/upscale" className="rounded-md px-2 py-1.5 text-sm text-neutral-300 hover:bg-neutral-900">Upscale</Link>
                  <Link href="/studio/video" className="rounded-md px-2 py-1.5 text-sm text-neutral-300 hover:bg-neutral-900">Video</Link>
                  <Link href="/studio/graph" className="rounded-md px-2 py-1.5 text-sm text-neutral-300 hover:bg-neutral-900">Graph</Link>
                </div>
              </div>
            </aside>

            {/* Center: controls */}
            <section className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="text-sm text-neutral-400">Prompt</div>
              <textarea
                value={spec.prompt}
                onChange={(e) => update("prompt", e.target.value)}
                className="mt-1 h-28 w-full resize-y rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-sm"
                placeholder="e.g., a cozy cabin interior lit by warm morning light, detailed wood grain, photorealistic"
              />
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Input label="Width" value={w} onChange={(v) => update("width", v)} />
                <Input label="Height" value={h} onChange={(v) => update("height", v)} />
                {spec.kind !== "image.upscale" && <Input label="Steps" value={spec.steps ?? 30} onChange={(v) => update("steps", v)} />}
                {spec.kind === "video.generate" && (
                  <>
                    <Input label="Frames" value={spec.frames ?? 48} onChange={(v) => update("frames", v)} />
                    <Input label="FPS" value={spec.fps ?? 12} onChange={(v) => update("fps", v)} />
                  </>
                )}
                <Input label="Guidance" value={spec.guidance ?? 5} step={0.5} onChange={(v) => update("guidance", v)} />
                <Select
                  label="Sampler"
                  value={spec.sampler ?? "dpmpp_2m"}
                  onChange={(v) => update("sampler", v as JobSpec["sampler"])}
                  options={["euler", "euler_a", "dpmpp_2m", "dpmpp_sde", "tcd"]}
                />
                <Select
                  label="Seed"
                  value={String(spec.seed ?? "random")}
                  onChange={(v) => update("seed", v === "random" ? "random" : Number(v))}
                  options={["random", "1", "2", "42", "1337"]}
                />
              </div>

              {/* Estimate row */}
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-sm">
                <div className="text-neutral-300">
                  Estimated credits: <span className="font-mono">{estCredits.toFixed(2)}</span>
                  <span className="ml-2 text-neutral-500">(~{Math.round(estLatency / 1000)}s)</span>
                </div>
                <div className="text-neutral-500">1 credit = 1 WU (local estimate)</div>
                {/* TODO: fetch real estimate via GET /v1/billing/estimate for exact per-region cost */}
              </div>

              <div className="mt-3 flex gap-2">
                <button onClick={generate} disabled={run.status === "running" || run.status === "queued"} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">
                  {run.status === "running" || run.status === "queued" ? "Running…" : "Generate"}
                </button>
                {run.status === "running" || run.status === "queued" ? (
                  <button onClick={cancel} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
                    Cancel
                  </button>
                ) : null}
              </div>
            </section>

            {/* Right: output */}
            <aside className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-neutral-200">Output</div>
                <div className="text-xs text-neutral-500">{run.status}</div>
              </div>
              <div className="mt-2 aspect-square w-full rounded-xl border border-neutral-800 bg-neutral-950">
                {/* Preview / Output */}
                {run.previewUrl && <img alt="preview" src={run.previewUrl} className="h-full w-full rounded-xl object-cover" />}
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
                <div className="h-full bg-neutral-300/40" style={{ width: `${run.pct}%` }} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                <button onClick={saveToVault} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 hover:border-neutral-500 hover:bg-neutral-100/10">Save to Vault</button>
                <button onClick={publishToGallery} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 hover:border-neutral-500 hover:bg-neutral-100/10">Publish</button>
                {run.outputUrl && <a href={run.outputUrl} download className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 hover:border-neutral-500 hover:bg-neutral-100/10">Download</a>}
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                Public Gallery uses invisible watermarking; Vault stays private unless you publish. Outputs not saved expire after retention.
              </p>
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}

function Input({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="block">
      <div className="text-sm text-neutral-300">{label}</div>
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
      />
    </label>
  );
}
function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <label className="block">
      <div className="text-sm text-neutral-300">{label}</div>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}
