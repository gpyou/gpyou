"use client";
import Link from "next/link";
import type { ReactNode } from "react";

export default function CTA({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center justify-center rounded-xl border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm font-medium text-neutral-100 hover:border-neutral-500 hover:bg-neutral-100/10"
    >
      {children}
    </Link>
  );
}
