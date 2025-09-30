// website/lib/env.ts
// Small client-side helpers to resolve Gateway/Relay bases for Admin tools.
// Resolution order (DEV):
// - process.env.NEXT_PUBLIC_GATEWAY_BASE / NEXT_PUBLIC_RELAY_BASE
// - localStorage["admin.gateway" / "admin.relay"]
// - defaults: http://127.0.0.1:8787 (gateway), http://127.0.0.1:9090 (relay)

export function getFromLS<T = any>(key: string): T | undefined {
  if (typeof window === "undefined") return undefined as any;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined as any;
  }
}

export function setToLS<T = any>(key: string, value: T) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function resolveBase(envVar: string | undefined, lsKey: string, fallback: string): string {
  const fromEnv = envVar && String(envVar).trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const fromLS = getFromLS<string>(lsKey);
  if (fromLS) return String(fromLS).replace(/\/$/, "");
  return fallback.replace(/\/$/, "");
}

export const GATEWAY_BASE: string = resolveBase(
  process.env.NEXT_PUBLIC_GATEWAY_BASE,
  "admin.gateway",
  "http://127.0.0.1:8787"
);

export const RELAY_BASE: string = resolveBase(
  process.env.NEXT_PUBLIC_RELAY_BASE,
  "admin.relay",
  "http://127.0.0.1:9090"
);

export const DEV_ADMIN_ENABLED: boolean = String(process.env.NEXT_PUBLIC_ENABLE_DEV_ADMIN || "") === "1";

// Developer convenience defaults used by Admin pages in dev.
// These only provide initial values; users can override in the UI and values persist to localStorage.
export const DEV_API_KEY: string = String(process.env.NEXT_PUBLIC_DEV_API_KEY || "sk_dev_ChangeMe");
export const DEV_PROVIDER_KEY: string = String(process.env.NEXT_PUBLIC_DEV_PROVIDER_KEY || "pk_dev_ChangeMe");
