"use client";
import type { ReactNode } from "react";

export default function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[#29323A] px-3 py-1 text-xs text-neutral-300">
      {children}
    </span>
  );
}
