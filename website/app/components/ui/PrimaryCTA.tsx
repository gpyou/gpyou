"use client";
import Link from "next/link";
import type { ReactNode } from "react";

export default function PrimaryCTA({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-[#2F6F6E] to-[#B87333] px-4 py-2 text-sm font-semibold text-white shadow-sm"
    >
      {children}
    </Link>
  );
}
