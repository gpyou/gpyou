// app/(provider-dashboard)/provider/settings/page.tsx
"use client";

import { useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function ProviderSettingsPage() {
  const [wallet, setWallet] = useState("0x");
  const [notifyIncidents, setNotifyIncidents] = useState(true);
  const [notifyClaims, setNotifyClaims] = useState(true);

  function save() {
    // TODO: POST /api/provider/settings
    alert("Saved (mock).");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", settings: "Settings" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">Manage payout wallet and notifications.</p>

          {/* Wallet */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Payout wallet</h2>
            <p className="mt-1 text-sm text-neutral-400">Ethereum/Arbitrum address for GPY payouts.</p>
            <input
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
              placeholder="0x…"
              className="mt-3 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm"
            />
            <div className="mt-2 text-xs text-neutral-500">We’ll verify ownership during the first claim.</div>
          </div>

          {/* Notifications */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Notifications</h2>
            <div className="mt-3 space-y-3 text-sm text-neutral-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={notifyIncidents} onChange={(e) => setNotifyIncidents(e.target.checked)} />
                Incident & region SLO alerts
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={notifyClaims} onChange={(e) => setNotifyClaims(e.target.checked)} />
                Claim & payout updates
              </label>
            </div>
          </div>

          <div className="mt-6">
            <button onClick={save} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm text-neutral-100 hover:border-neutral-500 hover:bg-neutral-100/10">
              Save changes
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
