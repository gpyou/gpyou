"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

function currency(n: number) {
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

const GPU_PRESETS = [
  { id: "custom", name: "Custom", watts: 300 },
  { id: "rtx4090", name: "RTX 4090 (24 GB)", watts: 450 },
  { id: "rtx5090", name: "RTX 5090 (32 GB)", watts: 500 },
  { id: "l40s", name: "L40S (48 GB)", watts: 350 },
  { id: "a100", name: "A100 80 GB", watts: 300 },
  { id: "h100", name: "H100 80 GB", watts: 350 },
] as const;

type GpuId = (typeof GPU_PRESETS)[number]["id"];

export default function CalculatorClient() {
  const [gpuPreset, setGpuPreset] = useState<GpuId>("rtx4090");
  const [watts, setWatts] = useState<number>(450);
  const [tokensPerSec, setTokensPerSec] = useState<number>(80); // average output tokens per second
  const [utilPct, setUtilPct] = useState<number>(50); // average utilization during online hours
  const [hoursPerDay, setHoursPerDay] = useState<number>(24);
  const [ratePerMillion, setRatePerMillion] = useState<number>(1.5); // USD per 1,000,000 output tokens
  const [kwhCost, setKwhCost] = useState<number>(0.12);

  const daily = useMemo(() => {
    const util = Math.max(0, Math.min(100, utilPct)) / 100;
    const tps = Math.max(0, tokensPerSec);
    const hours = Math.max(0, Math.min(24, hoursPerDay));
    const tokens = tps * 3600 * hours * util; // tokens/day
    const revenue = (tokens / 1_000_000) * ratePerMillion;
    const kwh = (watts / 1000) * hours * util; // energy/day
    const powerCost = kwh * kwhCost;
    const net = revenue - powerCost;
    return { tokens, revenue, kwh, powerCost, net };
  }, [tokensPerSec, utilPct, hoursPerDay, ratePerMillion, kwhCost, watts]);

  function applyPreset(id: GpuId) {
    const preset = GPU_PRESETS.find((p) => p.id === id);
    setGpuPreset(id);
    if (preset) setWatts(preset.watts);
  }

  return (
    <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Inputs */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 lg:col-span-2">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="text-xs text-neutral-400">GPU preset</label>
            <select
              value={gpuPreset}
              onChange={(e) => applyPreset(e.currentTarget.value as GpuId)}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
            >
              {GPU_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-neutral-400">GPU power draw (watts)</label>
            <input
              type="number"
              value={watts}
              min={50}
              max={1200}
              onChange={(e) => setWatts(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-neutral-400">Average output tokens per second</label>
            <input
              type="number"
              value={tokensPerSec}
              min={0}
              onChange={(e) => setTokensPerSec(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-neutral-400">Utilization during online hours (%)</label>
            <input
              type="number"
              value={utilPct}
              min={0}
              max={100}
              onChange={(e) => setUtilPct(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-neutral-400">Online hours per day</label>
            <input
              type="number"
              value={hoursPerDay}
              min={0}
              max={24}
              onChange={(e) => setHoursPerDay(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-neutral-400">Payout per 1,000,000 output tokens (USD)</label>
            <input
              type="number"
              value={ratePerMillion}
              min={0}
              step={0.01}
              onChange={(e) => setRatePerMillion(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-neutral-400">Electricity price (USD/kWh)</label>
            <input
              type="number"
              value={kwhCost}
              min={0}
              step={0.01}
              onChange={(e) => setKwhCost(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <p className="mt-3 text-xs text-neutral-500">
          Tip: Run your own local benchmark to estimate output tokens per second for the models you plan to cache.
        </p>
      </div>

      {/* Summary */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
        <div className="text-sm font-semibold text-neutral-200">Daily estimate</div>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-400">Tokens processed</dt>
            <dd className="text-neutral-100">
              {daily.tokens.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-neutral-400">Revenue</dt>
            <dd className="text-neutral-100">{currency(daily.revenue)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-neutral-400">Energy used</dt>
            <dd className="text-neutral-100">{daily.kwh.toFixed(2)} kWh</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-neutral-400">Power cost</dt>
            <dd className="text-neutral-100">{currency(daily.powerCost)}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt className="text-neutral-300">Net</dt>
            <dd className="text-neutral-100">{currency(daily.net)}</dd>
          </div>
        </dl>
        <div className="mt-4 border-t border-neutral-800 pt-4 text-sm">
          <div className="flex justify-between">
            <span className="text-neutral-400">Monthly net (30d)</span>
            <span className="font-semibold">{currency(daily.net * 30)}</span>
          </div>
        </div>
        <div className="mt-4 text-xs text-neutral-500">
          These values are illustrative and exclude taxes, hardware amortization, and network fees.
        </div>
      </div>

      <div className="lg:col-span-3 mt-6 flex flex-wrap items-center gap-3">
        <Link
          href="/providers/join"
          className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 hover:bg-neutral-800"
        >
          Join the network
        </Link>
        <Link
          href="/providers/download"
          className="rounded-xl bg-[var(--c-copper)] px-4 py-2 text-sm font-semibold text-black hover:opacity-90"
        >
          Download agent
        </Link>
      </div>
    </div>
  );
}

