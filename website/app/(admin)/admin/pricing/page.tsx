"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import { usePricingClient } from "@/lib/pricing.client";

type Override = {
  id: string;
  provider_id?: string | null;
  model_id?: string | null;
  region?: string | null;
  delta_pct?: number | null;
  floor?: number | null;
  ceiling?: number | null;
  reason?: string | null;
  created_at: string;
  expires_at?: string | null;
};

export default function AdminPricingPage() {
  const { spec } = usePricingClient();
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    provider_id: "",
    model_id: "",
    region: "",
    delta_pct: "",
    floor: "",
    ceiling: "",
    ttl_secs: "",
    reason: "",
  });

  useEffect(() => {
    async function fetchOverrides() {
      try {
        const res = await fetch(`${GATEWAY_BASE}/v1/admin/pricing/overrides`, { credentials: "include" });
        if (res.ok) setOverrides(await res.json());
      } catch {
        /* ignore */
      }
    }
    fetchOverrides();
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<string, { region: string; per1k: number; notes?: string }[]>();
    for (const row of spec?.models ?? []) {
      const arr = m.get(row.modelId) ?? [];
      arr.push({ region: row.region, per1k: row.per1kTokensCredits, notes: row.notes });
      m.set(row.modelId, arr);
    }
    return m;
  }, [spec]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Pricing</h1>
          <p className="mt-2 text-sm text-neutral-400">Current effective credits by model & region; manage overrides below.</p>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="mb-2 text-xl font-semibold">Effective rates (credits per 1k tokens)</h2>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Region</th>
                    <th className="px-3 py-2 font-medium">Cr/1k</th>
                    <th className="px-3 py-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {[...grouped.entries()].flatMap(([model, rows]) =>
                    rows.map((r, i) => (
                      <tr key={`${model}:${r.region}:${i}`} className="border-t border-neutral-800">
                        <td className="px-3 py-2 font-mono">{model}</td>
                        <td className="px-3 py-2">{r.region}</td>
                        <td className="px-3 py-2">{r.per1k.toFixed(3)}</td>
                        <td className="px-3 py-2 text-neutral-400">{r.notes ?? ""}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="mb-2 text-xl font-semibold">Overrides (latest first)</h2>
            <div className="mb-4 grid grid-cols-1 gap-2 md:grid-cols-3">
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Provider ID (UUID or blank)"
                value={form.provider_id}
                onChange={(e) => setForm((f) => ({ ...f, provider_id: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Model ID (e.g., gpt-4) or blank"
                value={form.model_id}
                onChange={(e) => setForm((f) => ({ ...f, model_id: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Region (* for any)"
                value={form.region}
                onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Delta % (e.g., 10 or -5)"
                value={form.delta_pct}
                onChange={(e) => setForm((f) => ({ ...f, delta_pct: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Floor USD (optional)"
                value={form.floor}
                onChange={(e) => setForm((f) => ({ ...f, floor: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="Ceiling USD (optional)"
                value={form.ceiling}
                onChange={(e) => setForm((f) => ({ ...f, ceiling: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600 md:col-span-2"
                placeholder="Reason (optional)"
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
              />
              <input
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm outline-none ring-1 ring-neutral-800 focus:ring-neutral-600"
                placeholder="TTL secs (optional)"
                value={form.ttl_secs}
                onChange={(e) => setForm((f) => ({ ...f, ttl_secs: e.target.value }))}
              />
              <button
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium disabled:opacity-60"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    const body: any = {};
                    const parse = (s: string) => (s.trim().length ? s.trim() : undefined);
                    const parseNum = (s: string) => (s.trim().length ? Number(s) : undefined);
                    body.provider_id = parse(form.provider_id);
                    body.model_id = parse(form.model_id);
                    body.region = parse(form.region);
                    body.delta_pct = parseNum(form.delta_pct);
                    body.floor = parseNum(form.floor);
                    body.ceiling = parseNum(form.ceiling);
                    body.ttl_secs = parseNum(form.ttl_secs);
                    body.reason = parse(form.reason);
                    const res = await fetch(`${GATEWAY_BASE}/v1/admin/pricing/overrides`, {
                      method: "POST",
                      credentials: "include",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(body),
                    });
                    if (res.ok) {
                      // refresh
                      const r = await fetch(`${GATEWAY_BASE}/v1/admin/pricing/overrides`, { credentials: "include" });
                      if (r.ok) setOverrides(await r.json());
                    }
                  } catch {}
                  setSubmitting(false);
                }}
              >
                {submitting ? "Saving..." : "Add / Update Override"}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">When</th>
                    <th className="px-3 py-2 font-medium">Expires</th>
                    <th className="px-3 py-2 font-medium">Provider</th>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Region</th>
                    <th className="px-3 py-2 font-medium">Δ%</th>
                    <th className="px-3 py-2 font-medium">Floor</th>
                    <th className="px-3 py-2 font-medium">Ceiling</th>
                    <th className="px-3 py-2 font-medium">Reason</th>
                    <th className="px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {overrides.map((o) => (
                    <tr key={o.id} className="border-t border-neutral-800">
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(o.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-neutral-300">
                        {o.expires_at ? new Date(o.expires_at).toLocaleString() : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{o.provider_id ?? "*"}</td>
                      <td className="px-3 py-2 font-mono text-xs">{o.model_id ?? "*"}</td>
                      <td className="px-3 py-2">{o.region ?? "*"}</td>
                      <td className="px-3 py-2">{o.delta_pct ?? 0}</td>
                      <td className="px-3 py-2">{o.floor ?? ""}</td>
                      <td className="px-3 py-2">{o.ceiling ?? ""}</td>
                      <td className="px-3 py-2 text-neutral-400">{o.reason ?? ""}</td>
                      <td className="px-3 py-2">
                        <button
                          className="rounded-md bg-red-600 px-2 py-1 text-xs"
                          onClick={async () => {
                            if (!confirm("Delete override?")) return;
                            try {
                              const res = await fetch(`${GATEWAY_BASE}/v1/admin/pricing/overrides/${o.id}`, {
                                method: "DELETE",
                                credentials: "include",
                              });
                              if (res.ok) {
                                setOverrides((prev) => prev.filter((r) => r.id !== o.id));
                              }
                            } catch {}
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
