"use client";
import type { ReactNode } from "react";

export default function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold text-neutral-100">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
      {hint && <div className="mt-2 text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}
