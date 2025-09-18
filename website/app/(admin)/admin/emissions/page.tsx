"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Config = {
  prov_pool_gpy?: number;
  prov_halflife_weeks?: number;
  prov_genesis_epoch?: number;
  prov_h0?: number;
  prov_heart_halflife_weeks?: number;
  prov_beta?: number;
  prov_theta?: number;
  prov_vram_baseline_gb?: number;
  source: string;
};

type Ep = { epoch: number; start: number; end: number; utilization: number; h_share: number; w_share: number; e_prov: number; e_work: number; e_hb: number };

export default function AdminEmissionsPage() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ep, setEp] = useState<Ep[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [c, r] = await Promise.all([
          fetch("/api/admin/emissions/config", { cache: "no-store" }),
          fetch("/api/admin/emissions/recent?count=8", { cache: "no-store" }),
        ]);
        setCfg(await c.json());
        setEp(await r.json());
      } catch (e: any) { setErr(e?.message || "load failed"); }
    })();
  }, []);

  function update<K extends keyof Config>(k: K, v: any) {
    setCfg((prev) => prev ? { ...prev, [k]: v } : prev);
  }

  async function save() {
    if (!cfg) return;
    setSaving(true); setErr(null);
    try {
      const body = { ...cfg }; delete (body as any).source;
      const res = await fetch("/api/admin/emissions/config", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(await res.text());
    } catch (e: any) { setErr(e?.message || "save failed"); }
    finally { setSaving(false); }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ admin: "Admin", emissions: "Emissions" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Provider Emissions</h1>
          <p className="mt-2 text-sm text-neutral-400">Configure emissions policy and view recent epoch shares.</p>

          {cfg && (
            <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm text-neutral-400">Config source: {cfg.source}</div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Field("Pool (GPY)", cfg.prov_pool_gpy, (v) => update("prov_pool_gpy", v))}
                {Field("HL_P (weeks)", cfg.prov_halflife_weeks, (v) => update("prov_halflife_weeks", v))}
                {Field("Genesis epoch", cfg.prov_genesis_epoch, (v) => update("prov_genesis_epoch", v))}
                {Field("H0", cfg.prov_h0, (v) => update("prov_h0", v))}
                {Field("HL_H (weeks)", cfg.prov_heart_halflife_weeks, (v) => update("prov_heart_halflife_weeks", v))}
                {Field("β", cfg.prov_beta, (v) => update("prov_beta", v))}
                {Field("θ", cfg.prov_theta, (v) => update("prov_theta", v))}
                {Field("VRAM baseline (GB)", cfg.prov_vram_baseline_gb, (v) => update("prov_vram_baseline_gb", v))}
              </div>
              <div className="mt-4 flex items-center gap-3">
                <button onClick={save} disabled={saving} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">{saving ? 'Saving…' : 'Save'}</button>
                <button onClick={async () => {
                  setRunning(true); setErr(null);
                  try {
                    const res = await fetch('/api/admin/emissions/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
                    if (!res.ok) throw new Error(await res.text());
                    // refresh recent
                    const r = await fetch('/api/admin/emissions/recent?count=8', { cache: 'no-store' });
                    setEp(await r.json());
                  } catch (e: any) { setErr(e?.message || 'run failed'); } finally { setRunning(false); }
                }} disabled={running} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">{running ? 'Running…' : 'Run now'}</button>
                {err && <span className="text-sm text-red-400">{err}</span>}
              </div>
            </div>
          )}

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Epoch", "Root", "Rebate rate (GPY/USD)", "Utilization", "H_share", "W_share", "E_prov", "E_hb", "E_work"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {ep.map((r) => (
                  <tr key={r.epoch} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{r.epoch}</td>
                    <td className="px-4 py-3 font-mono text-xs">{(r as any).root_hex || '—'}</td>
                    <td className="px-4 py-3">{(r as any).rebate_effective_gpy_per_usd != null ? (r as any).rebate_effective_gpy_per_usd.toFixed(4) : '—'}</td>
                    <td className="px-4 py-3">{(r.utilization*100).toFixed(1)}%</td>
                    <td className="px-4 py-3">{r.h_share.toFixed(3)}</td>
                    <td className="px-4 py-3">{r.w_share.toFixed(3)}</td>
                    <td className="px-4 py-3">{r.e_prov.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                    <td className="px-4 py-3">{r.e_hb.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                    <td className="px-4 py-3">{r.e_work.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                  </tr>
                ))}
                {!ep.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-neutral-400">No data</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}

function Field(label: string, value: any, onChange: (v: number | null) => void) {
  return (
    <label className="block">
      <div className="text-xs text-neutral-400">{label}</div>
      <input defaultValue={value ?? ''} onChange={(e) => {
        const v = e.target.value.trim();
        onChange(v === '' ? null : Number(v));
      }} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
    </label>
  );
}
