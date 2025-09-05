"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

// —— Types that mirror the Gateway Studio API (kept minimal for UX) ——

type StudioKind = "image.generate" | "image.upscale" | "video.generate";

interface StudioJobSpec {
  kind: StudioKind;
  model: string; // e.g. "sdxl", "flux-1-dev", "svd" (video)
  width: number;
  height: number;
  steps?: number;
  frames?: number; // for video
  batch?: number;
  upscale_factor?: number; // for image.upscale
  graph_json?: unknown; // optional Comfy graph in DEV direct-run mode
}

interface CreateJobResp {
  job_id: string;
  status: string; // PENDING
  estimate?: { wu_estimate?: number; price_usd?: number | null };
}

interface JobStatusResp {
  job_id: string;
  status: "PENDING" | "ASSIGNED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELED";
  wu_estimate?: number | null;
  wu_final?: number | null;
  error?: string | null;
}

// Provider heartbeat & lease lifecycle
interface ProviderHeartbeatReq {
  region?: string | null;
  capacity?: { max_parallel: number; in_use?: number };
  gpus?: { name?: string; vram_gb?: number; perf_norm?: number }[];
  supports?: {
    // kind is optional; if omitted, assume supports Studio image/video
    kinds?: StudioKind[];
    models?: string[]; // lower-case tags you can serve (e.g., ["sdxl", "flux", "svd"])
  };
  cached?: { models?: string[] };
}

interface Assignment {
  lease_id: string;
  job_id: string;
  spec: StudioJobSpec;
}

interface ProviderHeartbeatResp { assigned: Assignment[] }

// Lease progress / complete
interface LeaseProgressReq {
  stage?: string | null;
  note?: string | null;
}

interface LeaseCompleteReq {
  ok: boolean;
  wu_final?: number | null;
  model?: string | null;
  assets?: Array<{ url: string; kind?: string | null; bytes?: number | null }>;
}

// —— Small helpers ——
const LS_KEY = "gpy-admin-studio-settings";

interface StoredSettings {
  baseUrl: string;
  apiKey: string;
  providerKey: string;
  defaultRegion: string;
}

function useSettings() {
  const [settings, setSettings] = useState<StoredSettings>({
    baseUrl: "http://127.0.0.1:8080",
    apiKey: "",
    providerKey: "",
    defaultRegion: "global",
  });
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) setSettings({ ...settings, ...JSON.parse(raw) });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch {}
  }, [settings]);
  return { settings, setSettings } as const;
}

function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card text-card-foreground p-4 md:p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-base md:text-lg font-semibold">{title}</h2>
        {actions}
      </div>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={[
        "w-full rounded-xl border px-3 py-2 text-sm",
        "bg-background focus:outline-none focus:ring-2 focus:ring-primary/30",
        props.className || "",
      ].join(" ")}
    />
  );
}

function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={[
        "w-full rounded-xl border px-3 py-2 text-sm min-h-[120px]",
        "bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 font-mono",
        props.className || "",
      ].join(" ")}
    />
  );
}

function Button(
  { children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>
) {
  return (
    <button
      {...props}
      className={[
        "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium",
        "border bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50",
        props.className || "",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function GhostButton(
  { children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>
) {
  return (
    <button
      {...props}
      className={[
        "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium",
        "border bg-background hover:bg-accent disabled:opacity-50",
        props.className || "",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

export default function AdminStudioPage() {
  const { settings, setSettings } = useSettings();

  // —— Studio Spec form state ——
  const [kind, setKind] = useState<StudioKind>("image.generate");
  const [model, setModel] = useState("sdxl");
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [steps, setSteps] = useState<number | undefined>(30);
  const [frames, setFrames] = useState<number | undefined>(undefined);
  const [batch, setBatch] = useState<number | undefined>(1);
  const [upscale, setUpscale] = useState<number | undefined>(2);
  const [graphJsonRaw, setGraphJsonRaw] = useState<string>("");

  const spec = useMemo<StudioJobSpec>(() => {
    const s: StudioJobSpec = { kind, model, width, height } as StudioJobSpec;
    if (typeof steps === "number") s.steps = steps;
    if (typeof frames === "number") s.frames = frames;
    if (typeof batch === "number") s.batch = batch;
    if (typeof upscale === "number" && kind === "image.upscale") s.upscale_factor = upscale;
    if (graphJsonRaw.trim()) {
      try { s.graph_json = JSON.parse(graphJsonRaw); } catch {}
    }
    return s;
  }, [batch, frames, graphJsonRaw, height, kind, model, steps, upscale, width]);

  // —— Create job / estimate / status ——
  const [idemKey, setIdemKey] = useState<string>("dev-" + Math.random().toString(36).slice(2));
  const [creating, setCreating] = useState(false);
  const [lastJob, setLastJob] = useState<CreateJobResp | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatusResp | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const apiHeaders = useMemo(() => ({
    "Authorization": `Bearer ${settings.apiKey.trim()}`,
    "Content-Type": "application/json",
  }), [settings.apiKey]);

  const callJson = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const url = settings.baseUrl.replace(/\/$/, "") + path;
    const res = await fetch(url, { ...(init || {}), credentials: "include" });
    const text = await res.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!res.ok) throw new Error(data?.error || data?.message || res.statusText);
    return data as T;
  }, [settings.baseUrl]);

  const estimateWU = useCallback(async () => {
    const body = JSON.stringify(spec);
    const data = await callJson<{ model: string; wu?: number | null; price_usd?: number | null }>(
      "/v1/billing/estimate/studio",
      { method: "POST", headers: apiHeaders, body }
    );
    alert(`WU estimate: ${data.wu ?? "n/a"}\nPrice (USD est): ${data.price_usd ?? "n/a"}`);
  }, [apiHeaders, callJson, spec]);

  const createJob = useCallback(async () => {
    setCreating(true);
    try {
      const body = JSON.stringify(spec);
      const data = await callJson<CreateJobResp>(
        "/v1/studio/jobs",
        { method: "POST", headers: { ...apiHeaders, "Idempotency-Key": idemKey }, body }
      );
      setLastJob(data);
      // start polling
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const s = await callJson<JobStatusResp>(`/v1/studio/jobs/${data.job_id}`, { headers: apiHeaders });
          setJobStatus(s);
          if (["COMPLETED", "FAILED", "CANCELED"].includes(s.status)) {
            if (pollRef.current) clearInterval(pollRef.current);
          }
        } catch (e) {
          console.error(e);
        }
      }, 1500);
    } catch (e: any) {
      alert(`Create failed: ${e.message || e}`);
    } finally {
      setCreating(false);
    }
  }, [apiHeaders, callJson, idemKey, spec]);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  // —— Provider simulator ——
  const [provModels, setProvModels] = useState("sdxl, flux, svd");
  const [provKinds, setProvKinds] = useState<StudioKind[]>(["image.generate", "image.upscale", "video.generate"]);
  const [provMaxParallel, setProvMaxParallel] = useState(1);
  const [provGpuName, setProvGpuName] = useState("RTX 4090");
  const [provVram, setProvVram] = useState<number | undefined>(24);
  const [provPerfNorm, setProvPerfNorm] = useState<number | undefined>(1.0);
  const [assignments, setAssignments] = useState<Assignment[]>([]);

  const provHeaders = useMemo(() => ({
    "X-Provider-Key": settings.providerKey.trim(),
    "Content-Type": "application/json",
  }), [settings.providerKey]);

  const heartbeatOnce = useCallback(async () => {
    const body: ProviderHeartbeatReq = {
      region: settings.defaultRegion || undefined,
      capacity: { max_parallel: provMaxParallel, in_use: 0 },
      gpus: [{ name: provGpuName || undefined, vram_gb: provVram, perf_norm: provPerfNorm }],
      supports: {
        kinds: provKinds,
        models: provModels.split(",").map(s => s.trim().toLowerCase()).filter(Boolean),
      },
      cached: { models: [] },
    };
    const data = await callJson<ProviderHeartbeatResp>(
      "/v1/providers/heartbeat",
      { method: "POST", headers: provHeaders, body: JSON.stringify(body) }
    );
    setAssignments(data.assigned || []);
  }, [callJson, provHeaders, provKinds, provMaxParallel, provGpuName, provPerfNorm, provModels, provVram, settings.defaultRegion]);

  const sendProgress = useCallback(async (lease_id: string, note?: string) => {
    const body: LeaseProgressReq = { note: note || "working…" };
    await callJson<string>(`/v1/studio/leases/${lease_id}/progress`, { method: "POST", headers: provHeaders, body: JSON.stringify(body) });
  }, [callJson, provHeaders]);

  const completeLease = useCallback(async (lease_id: string, ok: boolean, wu_final?: number | null, assetUrl?: string | null) => {
    const body: LeaseCompleteReq = { ok, wu_final: wu_final ?? undefined };
    if (assetUrl) {
      body.assets = [{ url: assetUrl, kind: ok ? (kind === "video.generate" ? "video" : "image") : "log", bytes: null }];
    }
    await callJson<string>(`/v1/studio/leases/${lease_id}/complete`, { method: "POST", headers: provHeaders, body: JSON.stringify(body) });
    // refresh job status list if we were polling
  }, [callJson, provHeaders, kind]);

  // —— Usage preview (quick sanity that receipts are being written) ——
  const [days, setDays] = useState(7);
  const [usageRows, setUsageRows] = useState<Array<{ day: string; requests: number; price_usd: number }>>([]);
  const fetchUsage = useCallback(async () => {
    const data = await callJson<Array<{ day: string; requests: number; price_usd: number }>>(`/v1/usage/daily?days=${days}`, { headers: apiHeaders });
    setUsageRows(data);
  }, [apiHeaders, callJson, days]);

  // —— UI ——
  return (
    <div className="p-4 md:p-6 space-y-6">

      {/* Settings */}
      <Section title="Connection & Keys" actions={<GhostButton onClick={() => fetchUsage()}>Test usage</GhostButton>}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="space-y-1">
            <div className="text-xs font-medium">Gateway Base URL</div>
            <TextInput placeholder="http://127.0.0.1:8080" value={settings.baseUrl}
              onChange={e => setSettings(s => ({ ...s, baseUrl: e.target.value }))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Default Region</div>
            <TextInput placeholder="global" value={settings.defaultRegion}
              onChange={e => setSettings(s => ({ ...s, defaultRegion: e.target.value }))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">API Key (Bearer)</div>
            <TextInput placeholder="sk_…" value={settings.apiKey}
              onChange={e => setSettings(s => ({ ...s, apiKey: e.target.value }))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Provider Key (X-Provider-Key)</div>
            <TextInput placeholder="pk_… or DEV override"
              value={settings.providerKey}
              onChange={e => setSettings(s => ({ ...s, providerKey: e.target.value }))} />
          </label>
        </div>
        {usageRows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-4">Day</th>
                  <th className="py-1 pr-4">Requests</th>
                  <th className="py-1 pr-4">Price (USD)</th>
                </tr>
              </thead>
              <tbody>
                {usageRows.map(r => (
                  <tr key={r.day} className="border-t">
                    <td className="py-1 pr-4 font-mono">{r.day}</td>
                    <td className="py-1 pr-4">{r.requests}</td>
                    <td className="py-1 pr-4">{(r.price_usd || 0).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Studio Spec */}
      <Section title="Create Studio Job" actions={<GhostButton onClick={estimateWU}>Estimate WU</GhostButton>}>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1">
            <div className="text-xs font-medium">Kind</div>
            <select className="w-full rounded-xl border px-3 py-2 text-sm bg-background"
              value={kind} onChange={e => setKind(e.target.value as StudioKind)}>
              <option value="image.generate">image.generate</option>
              <option value="image.upscale">image.upscale</option>
              <option value="video.generate">video.generate</option>
            </select>
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Model</div>
            <TextInput placeholder="sdxl | flux | svd" value={model} onChange={e => setModel(e.target.value)} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Width</div>
            <TextInput type="number" value={width} onChange={e => setWidth(parseInt(e.target.value || "0", 10))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Height</div>
            <TextInput type="number" value={height} onChange={e => setHeight(parseInt(e.target.value || "0", 10))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Steps</div>
            <TextInput type="number" value={steps ?? 0} onChange={e => setSteps(e.target.value ? parseInt(e.target.value, 10) : undefined)} />
          </label>
          {kind === "video.generate" && (
            <label className="space-y-1">
              <div className="text-xs font-medium">Frames</div>
              <TextInput type="number" value={frames ?? 0} onChange={e => setFrames(e.target.value ? parseInt(e.target.value, 10) : undefined)} />
            </label>
          )}
          <label className="space-y-1">
            <div className="text-xs font-medium">Batch</div>
            <TextInput type="number" value={batch ?? 0} onChange={e => setBatch(e.target.value ? parseInt(e.target.value, 10) : undefined)} />
          </label>
          {kind === "image.upscale" && (
            <label className="space-y-1">
              <div className="text-xs font-medium">Upscale ×</div>
              <TextInput type="number" step="1" value={upscale ?? 2} onChange={e => setUpscale(e.target.value ? parseInt(e.target.value, 10) : undefined)} />
            </label>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3">
          <label className="space-y-1">
            <div className="text-xs font-medium">Graph JSON (optional, DEV direct-run via ComfyUI)</div>
            <TextArea placeholder={`{\n  "nodes": { ... }\n}`}
              value={graphJsonRaw}
              onChange={e => setGraphJsonRaw(e.target.value)} />
          </label>
          <div className="flex items-center gap-3">
            <label className="grow space-y-1">
              <div className="text-xs font-medium">Idempotency-Key</div>
              <TextInput value={idemKey} onChange={e => setIdemKey(e.target.value)} />
            </label>
            <Button onClick={createJob} disabled={!settings.apiKey || creating}>{creating ? "Creating…" : "Create job"}</Button>
          </div>
          {lastJob && (
            <div className="rounded-xl border p-3 bg-muted/40">
              <div className="text-xs text-muted-foreground">Job created</div>
              <div className="font-mono text-sm break-all">{lastJob.job_id}</div>
              {!!lastJob.estimate?.wu_estimate && (
                <div className="text-sm mt-1">Initial WU est: <span className="font-mono">{lastJob.estimate.wu_estimate.toFixed(2)}</span></div>
              )}
            </div>
          )}
          {jobStatus && (
            <div className="rounded-xl border p-3 bg-muted/40">
              <div className="flex items-center justify-between">
                <div className="font-medium">Status: <span className="font-mono">{jobStatus.status}</span></div>
                <div className="text-xs text-muted-foreground">job_id: {jobStatus.job_id}</div>
              </div>
              <div className="mt-1 text-sm grid grid-cols-1 md:grid-cols-3 gap-2">
                <div>WU est: <span className="font-mono">{jobStatus.wu_estimate ?? "—"}</span></div>
                <div>WU final: <span className="font-mono">{jobStatus.wu_final ?? "—"}</span></div>
                <div className="text-red-600">{jobStatus.error || ""}</div>
              </div>
            </div>
          )}
        </div>
      </Section>

      {/* Provider Simulator */}
      <Section title="Provider Simulator (claim & complete)" actions={<GhostButton onClick={heartbeatOnce}>Heartbeat & claim</GhostButton>}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1">
            <div className="text-xs font-medium">Models supported (comma list)</div>
            <TextInput value={provModels} onChange={e => setProvModels(e.target.value)} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Kinds</div>
            <div className="flex flex-wrap gap-2">
              {(["image.generate","image.upscale","video.generate"] as StudioKind[]).map(k => (
                <button key={k} type="button" onClick={() => setProvKinds(v => v.includes(k) ? v.filter(x => x!==k) : [...v,k])}
                  className={`px-2 py-1 rounded-lg border text-xs ${provKinds.includes(k) ? "bg-primary text-primary-foreground" : "bg-background"}`}>{k}</button>
              ))}
            </div>
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Max parallel</div>
            <TextInput type="number" value={provMaxParallel} onChange={e => setProvMaxParallel(parseInt(e.target.value || "0", 10))} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">GPU Name</div>
            <TextInput value={provGpuName} onChange={e => setProvGpuName(e.target.value)} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">VRAM (GB)</div>
            <TextInput type="number" value={provVram ?? 0} onChange={e => setProvVram(e.target.value ? parseInt(e.target.value, 10) : undefined)} />
          </label>
          <label className="space-y-1">
            <div className="text-xs font-medium">Perf Norm (vs 4090)</div>
            <TextInput type="number" step="0.1" value={provPerfNorm ?? 1} onChange={e => setProvPerfNorm(e.target.value ? parseFloat(e.target.value) : undefined)} />
          </label>
        </div>

        <div className="space-y-2">
          {assignments.length === 0 && (
            <div className="text-sm text-muted-foreground">No assignments yet. Click <em>Heartbeat & claim</em> to pull a job for this provider.</div>
          )}
          {assignments.map(a => (
            <div key={a.lease_id} className="rounded-xl border p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-medium">Assigned lease</div>
                <div className="text-xs text-muted-foreground font-mono">lease_id: {a.lease_id}</div>
              </div>
              <div className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">job_id</div>
                  <div className="font-mono break-all">{a.job_id}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">kind · model</div>
                  <div className="font-mono">{a.spec.kind} · {a.spec.model}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">size</div>
                  <div className="font-mono">{a.spec.width}×{a.spec.height}{typeof a.spec.frames === "number" ? ` · ${a.spec.frames}f` : ""}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <GhostButton onClick={() => sendProgress(a.lease_id, "starting")}>Progress ping</GhostButton>
                <GhostButton onClick={async () => {
                  const wu = prompt("WU final (leave blank = use estimate)")?.trim();
                  const url = prompt("Output URL to attach (optional)")?.trim();
                  await completeLease(a.lease_id, true, wu ? Number(wu) : undefined, url || undefined);
                  alert("Marked completed");
                }}>Complete ✓</GhostButton>
                <GhostButton onClick={async () => {
                  const url = prompt("Attach log URL (optional)")?.trim();
                  await completeLease(a.lease_id, false, undefined, url || undefined);
                  alert("Marked failed");
                }}>Fail ✗</GhostButton>
              </div>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
