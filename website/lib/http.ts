// website/lib/http.ts
// Thin fetch helpers with JSON parsing, latency capture, and provider auth.

export type FetchJsonOptions = {
  base?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: any;
  signal?: AbortSignal;
  credentials?: RequestCredentials | "auto";
};

export type JsonResult<T = any> = {
  url: string;
  status: number;
  ok: boolean;
  durationMs: number;
  data?: T;
  error?: any;
  rawText?: string;
  headers: Headers;
};

function joinUrl(base: string | undefined, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const b = (base || "").replace(/\/$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}

export async function fetchJson<T = any>(path: string, opts: FetchJsonOptions = {}): Promise<JsonResult<T>> {
  const url = joinUrl(opts.base, path);
  const headers: Record<string, string> = { "content-type": "application/json", ...(opts.headers || {}) };
  const method = (opts.method || (opts.body ? "POST" : "GET")).toUpperCase();
  // Default credential strategy: include for same-origin, omit for cross-origin unless explicitly overridden.
  let credentials: RequestCredentials | undefined;
  const desired = opts.credentials ?? "auto";
  if (desired === "auto") {
    if (typeof window !== "undefined") {
      try {
        const u = new URL(url, window.location.href);
        credentials = u.origin === window.location.origin ? "include" : "omit";
      } catch {
        credentials = "omit";
      }
    } else {
      // On server-side, treat absolute URLs as cross-origin
      credentials = /^https?:\/\//i.test(url) ? "omit" : "include";
    }
  } else {
    credentials = desired as RequestCredentials;
  }
  const init: RequestInit = { method, headers, signal: opts.signal, credentials };
  if (opts.body !== undefined) {
    init.body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
  }
  const t0 = Date.now();
  try {
    const r = await fetch(url, init);
    const durationMs = Date.now() - t0;
    const ct = r.headers.get("content-type") || "";
    let data: any = undefined;
    let rawText: string | undefined = undefined;
    if (ct.includes("application/json")) {
      try { data = await r.json(); } catch { /* fallthrough */ }
    } else {
      try { rawText = await r.text(); } catch { /* noop */ }
    }
    const res: JsonResult<T> = { url, status: r.status, ok: r.ok, durationMs, data, rawText, headers: r.headers };
    if (!r.ok && data === undefined && rawText) {
      // surface body as error when not JSON
      res.error = rawText;
    } else if (!r.ok && data !== undefined) {
      res.error = data;
    }
    return res;
  } catch (e: any) {
    const durationMs = Date.now() - t0;
    return { url, status: 0, ok: false, durationMs, error: { message: e?.message || String(e) }, headers: new Headers() };
  }
}

export function withProviderAuth(headers: Record<string, string> = {}, providerKey?: string | null): Record<string, string> {
  const h = { ...headers };
  if (providerKey && providerKey.trim()) {
    h["X-Provider-Key"] = providerKey.trim();
    h["Authorization"] = `Provider ${providerKey.trim()}`;
  }
  return h;
}
