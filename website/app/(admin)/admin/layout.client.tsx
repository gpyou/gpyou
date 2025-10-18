"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GATEWAY_BASE, DEV_API_KEY } from "@/lib/env";

// ---- Admin Layout (nav + breadcrumbs) ----
// Tailwind-only; no runtime deps. Clean, dark, responsive.
// Reads Gateway settings from localStorage to show quick env + health.

const NAV: Array<{ label: string; href: string }> = [
  { label: "Dashboard", href: "/admin" },
  { label: "Studio", href: "/admin/studio" },
  { label: "Models", href: "/admin/models" },
  { label: "Pricing", href: "/admin/pricing" },
  { label: "Providers", href: "/admin/providers" },
  { label: "Providers Onboarding", href: "/admin/providers-onboarding" },
  { label: "Packs", href: "/admin/packs" },
  { label: "Receipts", href: "/admin/receipts" },
  { label: "Rebates", href: "/admin/rebates" },
  { label: "Epochs", href: "/admin/merkle" },
  { label: "Emissions", href: "/admin/emissions" },
  { label: "Incidents", href: "/admin/incidents" },
  { label: "Abuse", href: "/admin/abuse" },
];

const LABELS: Record<string, string> = {
  admin: "Admin",
  studio: "Studio",
  models: "Models",
  providers: "Providers",
  pricing: "Pricing",
  "providers-onboarding": "Providers Onboarding",
  packs: "Model Packs",
  receipts: "Receipts",
  rebates: "Rebates",
  merkle: "Epochs",
  emissions: "Emissions",
  incidents: "Incidents",
  abuse: "Abuse",
};

function segmentLabel(seg: string) {
  return LABELS[seg] || seg.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function cx(...cls: (string | boolean | undefined | null)[]) {
  return cls.filter(Boolean).join(" ");
}

function HealthBadge() {
  const [status, setStatus] = useState<"idle" | "ok" | "bad">("idle");
  const [host, setHost] = useState<string>("");

  useEffect(() => {
    try {
      const gw = JSON.parse(localStorage.getItem("admin.gateway") || "null") || process.env.NEXT_PUBLIC_API_BASE || "";
      setHost(gw || "");
      if (!gw) return;
      const url = String(gw).replace(/\/$/, "") + "/health";
      const ctrl = new AbortController();
      fetch(url, { signal: ctrl.signal })
        .then((r) => setStatus(r.ok ? "ok" : "bad"))
        .catch(() => setStatus("bad"));
      return () => ctrl.abort();
    } catch {
      // ignore
    }
  }, []);

  const dot = status === "ok" ? "bg-emerald-500" : status === "bad" ? "bg-red-500" : "bg-zinc-500";

  return (
    <div title={host || "Gateway not set"} className="flex items-center gap-2 text-xs text-zinc-400">
      <span className={cx("h-2.5 w-2.5 rounded-full", dot)} />
      <span className="hidden sm:inline">{host ? new URL(host).host : "no-gateway"}</span>
    </div>
  );
}

function KeysBadge() {
  const [api, setApi] = useState(false);
  const [prov, setProv] = useState(false);
  useEffect(() => {
    try {
      setApi(!!JSON.parse(localStorage.getItem("admin.apiKey") || "\"\""));
      setProv(!!JSON.parse(localStorage.getItem("admin.providerKey") || "\"\""));
    } catch {}
  }, []);
  return (
    <div className="flex items-center gap-3 text-xs text-zinc-400">
      <span className={cx("px-2 py-0.5 rounded-md border", api ? "border-emerald-600/50" : "border-zinc-700/60")}>{api ? "API ✓" : "API —"}</span>
      <span className={cx("px-2 py-0.5 rounded-md border", prov ? "border-emerald-600/50" : "border-zinc-700/60")}>{prov ? "Provider ✓" : "Provider —"}</span>
    </div>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = useMemo(() => pathname.split("/").filter(Boolean), [pathname]);
  const items = parts.slice(0, 3); // admin scope is shallow; keep it tidy

  return (
    <nav aria-label="Breadcrumb" className="text-sm text-zinc-400">
      <ol className="flex items-center gap-2">
        {items.map((seg, i) => {
          const href = "/" + items.slice(0, i + 1).join("/");
          const label = segmentLabel(seg);
          const isLast = i === items.length - 1;
          return (
            <li key={href} className="flex items-center gap-2">
              {i > 0 && <span className="text-zinc-600">/</span>}
              {isLast ? (
                <span className="text-zinc-200 font-medium">{label}</span>
              ) : (
                <Link href={href} className="hover:underline">{label}</Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function SideNav() {
  const pathname = usePathname();
  return (
    <aside className="hidden md:block w-60 shrink-0 border-r border-zinc-900/80 bg-zinc-950/40">
      <div className="sticky top-0 h-[60px] px-4 flex items-center border-b border-zinc-900/80">
        <Link href="/admin" className="font-semibold tracking-tight text-zinc-100">Admin</Link>
      </div>
      <nav className="p-2">
        {NAV.map((n) => {
          const active = pathname === n.href || pathname.startsWith(n.href + "/");
          return (
            <Link
              key={n.href}
              href={n.href}
              className={cx(
                "block rounded-lg px-3 py-2 text-sm",
                active ? "bg-zinc-800/60 text-zinc-100" : "text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100"
              )}
            >
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="p-3 mt-2 border-t border-zinc-900/80 text-xs text-zinc-500">
        <div className="mb-1">Environment</div>
        <HealthBadge />
      </div>
    </aside>
  );
}

function TopBar() {
  return (
    <div className="sticky top-0 z-20 border-b border-zinc-900/80 bg-zinc-950/70 backdrop-blur">
      <div className="h-[60px] px-4 md:px-6 flex items-center justify-between gap-4">
        <Breadcrumbs />
        <div className="flex items-center gap-3">
          <KeysBadge />
          <Link href="/admin" className="text-xs rounded-lg border px-2.5 py-1 hover:bg-zinc-900/60">Settings</Link>
        </div>
      </div>
    </div>
  );
}

export default function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  // Auto-seed Admin settings (dev): set localStorage values if missing so users don't need to fill manually
  useEffect(() => {
    try {
      const ls = window.localStorage;
      const currentKey = (() => { try { return JSON.parse(ls.getItem("admin.apiKey") || "\"\""); } catch { return ""; } })();
      if (!currentKey) {
        ls.setItem("admin.apiKey", JSON.stringify(DEV_API_KEY || ""));
      }
      const currentGateway = (() => { try { return JSON.parse(ls.getItem("admin.gateway") || "\"\""); } catch { return ""; } })();
      if (!currentGateway) {
        ls.setItem("admin.gateway", JSON.stringify(GATEWAY_BASE || ""));
      }
    } catch {}
  }, []);
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-[1400px] flex">
        <SideNav />
        <div className="flex-1 min-w-0">
          <TopBar />
          <main className="p-4 md:p-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
