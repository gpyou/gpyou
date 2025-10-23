// website/lib/studio.ts
// Thin client for Studio API calls (browser-safe). Uses website API routes to avoid CORS/auth issues.

import { fetchJson, type JsonResult } from "@/lib/http";

export type StudioKind = "image.generate" | "image.upscale" | "video.generate";

export type StudioJobSpec = {
  kind: StudioKind;
  model: string;
  width: number;
  height: number;
  steps?: number;
  batch?: number;
  upscale_factor?: number; // for image.upscale
  graph_json?: unknown;
};

export type StudioEstimate = { wu_estimate: number; price_usd?: number | null };
export type CreateJobResp = { job_id: string; status: string; estimate: StudioEstimate };
export type JobStatusResp = {
  job_id: string;
  status: string;
  wu_estimate?: number | null;
  wu_final?: number | null;
  error?: string | null;
  // Optional metadata from providers (may include asset listings, etc.)
  meta?: any;
};

export async function estimate(spec: StudioJobSpec): Promise<JsonResult<StudioEstimate>> {
  return fetchJson("/api/studio/estimate", { method: "POST", body: spec, credentials: "include" });
}

export async function createJob(spec: StudioJobSpec, opts?: { idempotencyKey?: string }): Promise<JsonResult<CreateJobResp>> {
  const headers: Record<string, string> = {};
  if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  return fetchJson("/api/studio/jobs", { method: "POST", headers, body: spec, credentials: "include" });
}

export async function getJobStatus(jobId: string): Promise<JsonResult<JobStatusResp>> {
  return fetchJson(`/api/studio/jobs/${jobId}`, { method: "GET", credentials: "include" });
}

export async function cancelJob(jobId: string): Promise<JsonResult> {
  return fetchJson(`/api/studio/jobs/${jobId}`, { method: "DELETE", credentials: "include" });
}

// Upload helpers
export type UploadUrlReq = { job_id: string; kind: "input" | "output"; content_type: string; size_hint?: number; sha256?: string };
export type UploadUrlResp = { url: string; headers: Record<string, string>; object_key: string; bucket: string; expires_at: string };

export async function getUploadUrl(req: UploadUrlReq): Promise<JsonResult<UploadUrlResp>> {
  return fetchJson("/api/studio/upload-url", { method: "POST", body: req, credentials: "include" });
}

// Low-level PUT to presigned URL. Some S3 providers require exact headers.
export async function putToSignedUrl(
  url: string,
  headers: Record<string, string>,
  body: Blob | ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>
): Promise<Response> {
  return fetch(url, { method: "PUT", headers, body: body as any });
}

export async function getDownloadUrl(jobId: string, fileKey: string): Promise<JsonResult<{ url: string }>> {
  const params = new URLSearchParams({ job_id: jobId, file: fileKey });
  return fetchJson(`/api/studio/download-url?${params.toString()}`, { method: "GET", credentials: "include" });
}

// SSE events
export type StudioEvent =
  | { type: "status"; job_id: string; status: string; ts?: string }
  | { type: "progress"; job_id: string; pct?: number; stage?: string; message?: string; preview?: string; ts?: string }
  | { type: "ping" };

export type StudioEventCallbacks = {
  onStatus?: (ev: Extract<StudioEvent, { type: "status" }>) => void;
  onProgress?: (ev: Extract<StudioEvent, { type: "progress" }>) => void;
  onAny?: (ev: StudioEvent) => void;
};

export type StudioEventConnection = { close: () => void; source: EventSource };

export function connectEvents(jobId: string, cb: StudioEventCallbacks = {}): StudioEventConnection {
  // Use website API proxy to preserve cookies
  const url = `/api/studio/jobs/${encodeURIComponent(jobId)}/events`;
  const es = new EventSource(url);
  const close = () => es.close();
  es.addEventListener("status", (e: MessageEvent) => {
    try {
      const data = JSON.parse((e as MessageEvent<string>).data);
      const ev: StudioEvent = { type: "status", job_id: data.job_id, status: String(data.status), ts: data.ts };
      cb.onAny?.(ev);
      cb.onStatus?.(ev);
    } catch {
      // ignore parse errors
    }
  });
  es.addEventListener("progress", (e: MessageEvent) => {
    try {
      const data = JSON.parse((e as MessageEvent<string>).data);
      const ev: StudioEvent = {
        type: "progress",
        job_id: data.job_id,
        pct: typeof data.pct === "number" ? data.pct : undefined,
        stage: data.stage,
        message: data.message,
        preview: data.preview,
        ts: data.ts,
      };
      cb.onAny?.(ev);
      cb.onProgress?.(ev);
    } catch {
      // ignore
    }
  });
  es.addEventListener("ping", () => {
    cb.onAny?.({ type: "ping" });
  });
  return { close, source: es };
}

// Pricing/UI helpers
export function insufficientCredits(credits: number | null | undefined, estimateWu: number | null | undefined): boolean {
  if (!credits || !estimateWu) return false; // unknown → do not block (button can still be enabled but we’ll server‑check)
  return estimateWu > credits;
}

// Upload validators (exported for tests)
export function validateImageFile(file: File, opts?: { maxBytes?: number }): { ok: true } | { ok: false; reason: string } {
  const maxBytes = opts?.maxBytes ?? 25 * 1024 * 1024; // 25 MB default
  const ct = (file.type || "").toLowerCase();
  const allowed = ["image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(ct)) {
    return { ok: false, reason: `Unsupported type: ${file.type || "unknown"}` };
  }
  if (file.size > maxBytes) {
    return { ok: false, reason: `File too large (${Math.round(file.size / 1024 / 1024)}MB)` };
  }
  return { ok: true };
}

export async function sha256Hex(input: Blob | ArrayBuffer | Uint8Array): Promise<string> {
  let data: ArrayBuffer;
  if (input instanceof Blob) data = await input.arrayBuffer();
  else if (input instanceof Uint8Array) {
    // Create a tight ArrayBuffer view for the segment used by the Uint8Array
    const buf = input.buffer as ArrayBuffer;
    if (input.byteOffset === 0 && input.byteLength === buf.byteLength) data = buf;
    else data = buf.slice(input.byteOffset, input.byteOffset + input.byteLength);
  }
  else data = input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
