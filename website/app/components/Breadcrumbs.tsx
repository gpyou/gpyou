// app/components/Breadcrumbs.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type Crumb = { href: string; label: string };

type Props = {
  /** If provided, renders these crumbs directly (marketing pages). */
  items?: Crumb[];
  /** Back-compat aliases (will be merged if present). */
  paths?: Crumb[];
  segments?: Crumb[];

  /** Path-derived mode (legal/docs). */
  baseHref?: string; // default "/docs"
  baseLabel?: string; // default "Docs"
  overrides?: Record<string, string>;

  /** Extra classes for the outer bar. */
  className?: string;
};

const DEFAULT_OVERRIDES: Record<string, string> = {
  docs: "Docs",
  legal: "Legal",
  onchain: "On-chain",
  providers: "Providers",
  "gpy-token": "GPY Token",
  quickstart: "Quickstart",
  overview: "Overview",
};

function titleize(slug: string) {
  return slug
    .split("-")
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export default function Breadcrumbs({
  items,
  paths,
  segments,
  baseHref = "/docs",
  baseLabel = "Docs",
  overrides = {},
  className = "",
}: Props) {
  // Call hooks unconditionally
  const pathname = usePathname() || "/";

  // ===== Determine crumb source =====
  const explicitCrumbs: Crumb[] = (items ?? [])
    .concat(paths ?? [])
    .concat(segments ?? []);

  const crumbs: Crumb[] = [];

  if (explicitCrumbs.length > 0) {
    // Use explicit list verbatim
    explicitCrumbs.forEach((c) => crumbs.push(c));
  } else {
    // Path-derived (legal/docs style)
    const clean = pathname.split("?")[0].split("#")[0];
    const labels = { ...DEFAULT_OVERRIDES, ...overrides };

    const parts = clean.split("/").filter(Boolean); // ['legal','privacy']
    const base = baseHref.replace(/\/+$/, "").replace(/^\//, ""); // 'legal'
    const baseIdx = parts.indexOf(base);
    const startIdx = baseIdx >= 0 ? baseIdx + 1 : 0;
    const trail = parts.slice(startIdx); // ['privacy']

    // Root crumb (always present in path-derived mode)
    const rootHref =
      baseIdx >= 0 ? `/${parts.slice(0, baseIdx + 1).join("/")}` : baseHref || "/docs";
    const rootLabel = baseLabel || "Docs";

    crumbs.push({ href: rootHref, label: rootLabel });

    // Dynamic segments
    trail.forEach((seg, i) => {
      const href = "/" + parts.slice(0, startIdx + i + 1).join("/");
      const label = labels[seg] ?? titleize(decodeURIComponent(seg));
      crumbs.push({ href, label });
    });
  }

  if (crumbs.length === 0) return null;

  // ===== Render (matches the legal look) =====
  return (
    <div
      className={[
        "w-full border-b border-neutral-900 bg-neutral-950/60",
        className,
      ].join(" ")}
    >
      <nav
        aria-label="Breadcrumb"
        className="mx-auto max-w-6xl overflow-x-auto px-6 py-3 text-xs text-neutral-400"
      >
        <ol className="flex items-center gap-2 whitespace-nowrap">
          {crumbs.map((c, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <li key={`${c.href}-${idx}`} className="flex items-center gap-2">
                {idx > 0 && (
                  // Chevron separator (SVG avoids unescaped character warnings)
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    className="opacity-60"
                    aria-hidden="true"
                  >
                    <path
                      d="M9 6l6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}

                {isLast ? (
                  <span className="text-neutral-300" aria-current="page">
                    {c.label}
                  </span>
                ) : (
                  <Link href={c.href} className="hover:text-neutral-200">
                    {c.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
