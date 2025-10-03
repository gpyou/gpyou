"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import { fetchJson } from "@/lib/http";

type MeResp = { provider_id: string; status: string; payout_address?: string; latest_benchmark?: any };

export default function ProviderDashboardPage() {
  const [token, setToken] = useState<string>("");
  const [me, setMe] = useState<MeResp | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try { const t = localStorage.getItem("provider.onboardToken") || ""; setToken(t); } catch {}
  }, []);
  useEffect(() => {
    if (!token) { setLoading(false); return; }
    (async () => {
      const r = await fetchJson<MeResp>("/v1/providers/onboard/me", { base: GATEWAY_BASE, method: "GET", headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) setMe(r.data || null);
      setLoading(false);
    })();
  }, [token]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Provider Dashboard</h1>
        {!token && (
          <p className="mt-3 text-neutral-400">No onboarding token found. Start at <Link className="underline" href="/providers/join">/providers/join</Link>.</p>
        )}
        {loading && <p className="mt-4 text-neutral-400">Loading…</p>}
        {!loading && me && (
          <div className="mt-6 space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm text-neutral-300">Provider ID: <span className="font-mono text-neutral-200">{me.provider_id}</span></div>
            <div className="text-sm text-neutral-300">Status: <span className="font-medium">{me.status}</span></div>
            <div className="text-sm text-neutral-300">Payout wallet: {me.payout_address || "—"}</div>
            <div className="text-sm text-neutral-300">Latest benchmark: {me.latest_benchmark ? "present" : "—"}</div>
            {me.status === "approved" && (
              <div className="rounded border border-neutral-800 bg-neutral-950 p-3 text-sm text-neutral-300">
                <div className="font-medium text-neutral-100">You’re approved.</div>
                <div className="mt-1">Run the Agent to begin serving jobs. See <Link className="underline" href="/docs/providers/install">Install</Link> and <Link className="underline" href="/providers/download">Download</Link>.</div>
              </div>
            )}
            {me.status !== "approved" && (
              <div className="rounded border border-neutral-800 bg-neutral-950 p-3 text-sm text-neutral-300">Under review. We’ll notify you once approved.</div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
