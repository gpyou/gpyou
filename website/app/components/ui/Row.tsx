"use client";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export default function Row({ icon: Icon, title, desc, actions }: { icon: LucideIcon; title: string; desc: string; actions?: ReactNode }) {
  return (
    <div className="grid gap-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4 md:grid-cols-[auto,1fr,auto] md:items-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-900">
        <Icon className="h-5 w-5 text-neutral-300" />
      </div>
      <div>
        <div className="font-medium">{title}</div>
        <div className="mt-1 text-sm text-neutral-400">{desc}</div>
      </div>
      {actions && <div className="justify-self-end">{actions}</div>}
    </div>
  );
}
