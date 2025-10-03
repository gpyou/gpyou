"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DOCS_SECTIONS } from "@/app/docs/_nav";
import { useAuth } from "./AuthContext";

type NavItem = { href: string; label: string; external?: boolean };
type NavGroup = { id: string; label: string; href?: string; items: NavItem[] };

const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
  domain: "gpynet.com",
};

function isActivePath(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export default function SiteHeader() {
  const { user, setUser } = useAuth();
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 2);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Studio group — app first, then marketing; no "Overview" item
  const STUDIO_GROUP: NavGroup = {
    id: "studio",
    label: "Studio",
    href: "/studio",
    items: [
      // App surfaces
      { href: "/studio/image", label: "Image" },
      { href: "/studio/video", label: "Video" },
      { href: "/studio/vault", label: "Vault" },
      { href: "/studio/gallery", label: "Gallery" },
      { href: "/studio/marketplace", label: "Marketplace" },
      { href: "/studio/graph", label: "Graph (preview)" },
      // Marketing
      { href: "/studio/presets", label: "Presets" },
      { href: "/studio/examples", label: "Examples" },
      { href: "/studio/how-it-works", label: "How it works" },
      { href: "/studio/faq", label: "FAQ" },
      { href: "/studio/changelog", label: "Changelog" },
    ],
  };

  // Models group
  const MODELS_GROUP: NavGroup = {
    id: "models",
    label: "Models",
    href: "/models",
    items: [
      { href: "/models", label: "Catalog" },
      { href: "/models/compare", label: "Compare" },
      { href: "/models/packs", label: "Model Packs" },
      { href: "/benchmarks", label: "Benchmarks" },
    ],
  };

  // Providers group (+ Provider Console quick link)
  const PROVIDERS_GROUP: NavGroup = {
    id: "providers",
    label: "Providers",
    href: "/providers",
    items: [
      { href: "/provider", label: "Provider Console" },
      { href: "/providers/earnings", label: "Earnings & Claims" },
      { href: "/providers/join", label: "Join (how to start)" },
      { href: "/providers/earnings-calculator", label: "Earnings calculator" },
      { href: "/providers/download", label: "Download" },
      { href: "/providers/faq", label: "FAQ" },
      { href: "/docs/providers/overview", label: "Docs: Overview" },
      { href: "/docs/providers/install", label: "Docs: Install" },
      { href: "/docs/providers/hardware-requirements", label: "Docs: Hardware" },
      { href: "/docs/providers/payouts", label: "Docs: Payouts" },
      { href: "/docs/providers/reputation-quality", label: "Docs: Reputation" },
      { href: "/docs/providers/troubleshooting", label: "Docs: Troubleshooting" },
    ],
  };

  // Investors group
  const INVESTORS_GROUP: NavGroup = {
    id: "investors",
    label: "Investors",
    href: "/investors",
    items: [
      { href: "/investors", label: "Overview" },
      { href: "/investors/token", label: "Token (utility)" },
      { href: "/investors/compliance", label: "Compliance" },
      { href: "/investors/faq", label: "FAQ" },
      { href: "/network", label: "Network" },
      { href: "/status", label: "Status" },
    ],
  };

  // Network group
  const NETWORK_GROUP: NavGroup = {
    id: "network",
    label: "Network",
    href: "/network",
    items: [
      { href: "/network", label: "Overview" },
      { href: "/network/map", label: "Map" },
      { href: "/network/latency", label: "Latency" },
      { href: "/status", label: "Status" },
    ],
  };

  // Docs mega menu (derived from /docs/_nav)
  const DOCS_MEGA = useMemo(() => {
    const order = ["start", "build", "security", "providers", "onchain", "operate"] as const;
    const sections = order
      .map((id) => DOCS_SECTIONS.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    const columns = sections.map((s) => ({
      title: s.title,
      items: s.items.map((it) => ({ href: it.href, label: it.title, external: it.external })),
    }));
    return { id: "docs", label: "Docs", href: "/docs", columns };
  }, []);

  // Top links (unchanged)
  const PRIMARY_TOP = [
    { key: "dashboard", label: "Dashboard", href: "/dashboard" },
    { key: "playground", label: "Playground", href: "/playground" },
    { key: "pricing", label: "Pricing", href: "/pricing" },
  ];
  const SECONDARY_TOP = [
    { key: "about", label: "About", href: "/about" },
    { key: "contact", label: "Contact", href: "/contact" },
    { key: "blog", label: "Blog", href: "/blog" },
    { key: "token", label: "Token", href: "/token" },
  ];

  const linkClass = (active: boolean) =>
    ["transition-colors", active ? "text-white" : "text-neutral-300 hover:text-white"].join(" ");

  return (
    <header
      className={[
        "sticky top-0 z-50 border-b transition-colors",
        scrolled
          ? "bg-neutral-950/95 supports-[backdrop-filter]:backdrop-blur border-neutral-900"
          : "bg-[var(--c-carbon)] border-neutral-900",
      ].join(" ")}
      onMouseLeave={() => setOpenGroup(null)}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-4">
        {/* Brand */}
        <Link href="/" className="group flex shrink-0 items-center gap-2 text-base font-semibold tracking-tight">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M6 18L18 6M4 12h16M12 4v16" stroke="var(--c-copper)" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="whitespace-nowrap" style={{ color: "var(--header-brand, white)" }}>
            {BRAND.name}
          </span>
          <span
            className="ml-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium tracking-wide"
            style={{ color: "var(--c-carbon)", backgroundColor: "var(--c-verdigris)" }}
          >
            {BRAND.short}
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="relative hidden min-w-0 flex-1 items-center justify-center gap-4 whitespace-nowrap text-[13px] md:flex" aria-label="Main">
          <Dropdown id={STUDIO_GROUP.id} label={STUDIO_GROUP.label} href={STUDIO_GROUP.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/studio", pathname)} widthClass="w-60">
            {STUDIO_GROUP.items.map((it) => (
              <Link key={it.href} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                {it.label}
              </Link>
            ))}
          </Dropdown>

          <Dropdown id={MODELS_GROUP.id} label={MODELS_GROUP.label} href={MODELS_GROUP.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/models", pathname)} widthClass="w-64">
            {MODELS_GROUP.items.map((it) => (
              <Link key={it.href} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                {it.label}
              </Link>
            ))}
          </Dropdown>

          <Dropdown id={DOCS_MEGA.id} label={DOCS_MEGA.label} href={DOCS_MEGA.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/docs", pathname)} widthClass="w-[720px]" mega>
            <div className="grid grid-cols-3 gap-4 p-2">
              {DOCS_MEGA.columns.map((col) => (
                <div key={col.title} className="min-w-0">
                  <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{col.title}</div>
                  <ul className="space-y-1">
                    {col.items.map((it) => (
                      <li key={it.href}>
                        <Link href={it.href} className="block truncate rounded-lg px-2 py-1.5 text-neutral-300 hover:bg-neutral-900 hover:text-white" title={it.label}>
                          {it.label}
                          {it.external ? <span className="ml-1 text-[10px] text-neutral-500">↗</span> : null}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="border-t border-neutral-900 p-3 text-xs text-neutral-500">
              Looking for API base URL & headers? See{" "}
              <Link href="/docs/api-reference/headers" className="underline underline-offset-4">
                API Headers
              </Link>
              .
            </div>
          </Dropdown>

          <Dropdown id={PROVIDERS_GROUP.id} label={PROVIDERS_GROUP.label} href={PROVIDERS_GROUP.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/providers", pathname)} widthClass="w-[360px]">
            {PROVIDERS_GROUP.items.map((it) => (
              <Link key={it.href} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                {it.label}
              </Link>
            ))}
          </Dropdown>

          <Dropdown id={INVESTORS_GROUP.id} label={INVESTORS_GROUP.label} href={INVESTORS_GROUP.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/investors", pathname)} widthClass="w-60">
            {INVESTORS_GROUP.items.map((it) => (
              <Link key={it.href} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                {it.label}
              </Link>
            ))}
          </Dropdown>

          <Dropdown id={NETWORK_GROUP.id} label={NETWORK_GROUP.label} href={NETWORK_GROUP.href!} openGroup={openGroup} setOpenGroup={setOpenGroup} active={isActivePath("/network", pathname)} widthClass="w-56">
            {NETWORK_GROUP.items.map((it) => (
              <Link key={it.href} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                {it.label}
              </Link>
            ))}
          </Dropdown>

          {[
            { key: "dashboard", label: "Dashboard", href: "/dashboard" },
            { key: "playground", label: "Playground", href: "/playground" },
            { key: "chat", label: "Chat", href: "/chat" },
            { key: "pricing", label: "Pricing", href: "/pricing" },
          ].map((l) => (
            <Link key={l.key} href={l.href} className={linkClass(isActivePath(l.href, pathname))}>
              {l.label}
            </Link>
          ))}

          <div className="hidden xl:flex xl:gap-4">
            {[
              { key: "about", label: "About", href: "/about" },
              { key: "contact", label: "Contact", href: "/contact" },
              { key: "blog", label: "Blog", href: "/blog" },
              { key: "token", label: "Token", href: "/token" },
            ].map((l) => (
              <Link key={l.key} href={l.href} className={linkClass(isActivePath(l.href, pathname))}>
                {l.label}
              </Link>
            ))}
          </div>

          <div className="xl:hidden">
            <Dropdown id="more" label="More" openGroup={openGroup} setOpenGroup={setOpenGroup} active={false} widthClass="w-48">
              {[
                { key: "about", label: "About", href: "/about" },
                { key: "contact", label: "Contact", href: "/contact" },
                { key: "blog", label: "Blog", href: "/blog" },
                { key: "token", label: "Token", href: "/token" },
              ].map((it) => (
                <Link key={it.key} href={it.href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                  {it.label}
                </Link>
              ))}
            </Dropdown>
          </div>
        </nav>

        {/* Right actions */}
        <div className="hidden shrink-0 items-center gap-2 md:flex">
          {user ? (
            <div className="relative">
              <button
                onClick={() => setAccountOpen((v) => !v)}
                className="rounded-xl border border-neutral-800/70 px-3 py-2 text-[13px] text-neutral-100 hover:bg-neutral-900/60 focus:outline-none focus:ring-2 focus:ring-[var(--c-copper)]/60"
              >
                Account ▾
              </button>
              {accountOpen && (
                <div className="absolute right-0 mt-2 w-40 rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                  <Link href="/account" className="block px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-900 hover:text-white">
                    Account
                  </Link>
                  <button
                    onClick={async () => {
                      try { document.cookie = "dev_ok=; Max-Age=0; Path=/"; } catch {}
                      await fetch(`${process.env.NEXT_PUBLIC_GATEWAY_BASE || "http://127.0.0.1:8787"}/api/auth/logout`, { method: "POST", credentials: "include" });
                      setUser(null);
                      setAccountOpen(false);
                    }}
                    className="block w-full px-3 py-2 text-left text-sm text-neutral-300 hover:bg-neutral-900 hover:text-white"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link href="/auth/login" className="rounded-xl border border-neutral-800/70 px-3 py-2 text-[13px] text-neutral-100 hover:bg-neutral-900/60 focus:outline-none focus:ring-2 focus:ring-[var(--c-copper)]/60">
                Sign in
              </Link>
              <Link
                href="/auth/register"
                className="rounded-xl px-3 py-2 text-[13px] font-medium text-neutral-900 hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[var(--c-copper)]/60"
                style={{ backgroundColor: "var(--c-copper)" }}
              >
                Get API Key
              </Link>
            </>
          )}
        </div>

        {/* Mobile hamburger */}
        <button
          className="inline-flex items-center justify-center rounded-lg border border-neutral-800 p-2 text-neutral-300 hover:bg-neutral-900/60 md:hidden"
          aria-label="Toggle menu"
          aria-expanded={open}
          onClick={() => {
            setOpen((v) => !v);
            setMobileOpen(null);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            {open ? (
              <path d="M6 6l12 12M6 18L18 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            ) : (
              <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className={["md:hidden border-t border-neutral-900", scrolled ? "bg-neutral-950" : "bg-[var(--c-carbon)]"].join(" ")}>
          <div className="mx-auto max-w-7xl px-6 py-3">
            <nav className="flex flex-col gap-3 text-sm" aria-label="Mobile">
              <MobileGroup
                id="m-studio"
                label="Studio"
                rootHref="/studio"
                items={STUDIO_GROUP.items}
                mobileOpen={mobileOpen}
                setMobileOpen={setMobileOpen}
                closeAll={() => setOpen(false)}
              />
              <MobileGroup
                id="m-models"
                label="Models"
                rootHref="/models"
                items={MODELS_GROUP.items}
                mobileOpen={mobileOpen}
                setMobileOpen={setMobileOpen}
                closeAll={() => setOpen(false)}
              />
              <MobileDocs id="m-docs" label="Docs" rootHref="/docs" mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} closeAll={() => setOpen(false)} />
              <MobileGroup
                id="m-providers"
                label="Providers"
                rootHref="/providers"
                items={PROVIDERS_GROUP.items}
                mobileOpen={mobileOpen}
                setMobileOpen={setMobileOpen}
                closeAll={() => setOpen(false)}
              />
              <MobileGroup
                id="m-investors"
                label="Investors"
                rootHref="/investors"
                items={INVESTORS_GROUP.items}
                mobileOpen={mobileOpen}
                setMobileOpen={setMobileOpen}
                closeAll={() => setOpen(false)}
              />
              <MobileGroup
                id="m-network"
                label="Network"
                rootHref="/network"
                items={NETWORK_GROUP.items}
                mobileOpen={mobileOpen}
                setMobileOpen={setMobileOpen}
                closeAll={() => setOpen(false)}
              />

              {[
                { key: "dashboard", label: "Dashboard", href: "/dashboard" },
                { key: "playground", label: "Playground", href: "/playground" },
                { key: "chat", label: "Chat", href: "/chat" },
                { key: "pricing", label: "Pricing", href: "/pricing" },
                { key: "about", label: "About", href: "/about" },
                { key: "contact", label: "Contact", href: "/contact" },
                { key: "blog", label: "Blog", href: "/blog" },
                { key: "token", label: "Token", href: "/token" },
              ].map((l) => (
                <Link key={l.key} href={l.href} onClick={() => setOpen(false)} className="rounded-lg px-2 py-2 text-neutral-300 hover:bg-neutral-900 hover:text-white">
                  {l.label}
                </Link>
              ))}

              <div className="mt-2 flex gap-3">
                {user ? (
                  <>
                    <Link
                      href="/account"
                      className="flex-1 rounded-xl border border-neutral-800/70 px-4 py-2 text-center text-sm text-neutral-100 hover:bg-neutral-900/60"
                      onClick={() => setOpen(false)}
                    >
                      Account
                    </Link>
                    <button
                      onClick={async () => {
                        try { document.cookie = "dev_ok=; Max-Age=0; Path=/"; } catch {}
                        await fetch(`${process.env.NEXT_PUBLIC_GATEWAY_BASE || "http://127.0.0.1:8787"}/api/auth/logout`, { method: "POST", credentials: "include" });
                        setUser(null);
                        setOpen(false);
                      }}
                      className="flex-1 rounded-xl border border-neutral-800/70 px-4 py-2 text-center text-sm text-neutral-100 hover:bg-neutral-900/60"
                    >
                      Sign out
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/auth/login"
                      className="flex-1 rounded-xl border border-neutral-800/70 px-4 py-2 text-center text-sm text-neutral-100 hover:bg-neutral-900/60"
                      onClick={() => setOpen(false)}
                    >
                      Sign in
                    </Link>
                    <Link
                      href="/auth/register"
                      className="flex-1 rounded-xl px-4 py-2 text-center text-sm font-medium text-neutral-900 hover:brightness-95"
                      style={{ backgroundColor: "var(--c-copper)" }}
                      onClick={() => setOpen(false)}
                    >
                      Get API Key
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}

/** Desktop dropdown (regular or mega) **/
function Dropdown(props: {
  id: string;
  label: string;
  href?: string;
  openGroup: string | null;
  setOpenGroup: (v: string | null) => void;
  active: boolean;
  widthClass: string;
  mega?: boolean;
  children?: React.ReactNode;
}) {
  const { id, label, href, openGroup, setOpenGroup, active, widthClass, mega, children } = props;
  return (
    <div className="relative shrink-0" onMouseEnter={() => setOpenGroup(id)} onFocus={() => setOpenGroup(id)}>
      <Link href={href || "#"} className={["transition-colors", active ? "text-white" : "text-neutral-300 hover:text-white"].join(" ")}>
        {label}
        <span className="ml-1 inline-block align-middle">▾</span>
      </Link>
      {openGroup === id && (
        <div className={["absolute left-0 top-full mt-2 rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl", mega ? "p-0" : "p-2", widthClass].join(" ")} role="menu">
          {children}
        </div>
      )}
    </div>
  );
}

/** Mobile helpers **/
function MobileGroup(props: {
  id: string;
  label: string;
  rootHref: string;
  items: NavItem[];
  mobileOpen: string | null;
  setMobileOpen: (v: string | null) => void;
  closeAll: () => void;
}) {
  const { id, label, rootHref, items, mobileOpen, setMobileOpen, closeAll } = props;
  const open = mobileOpen === id;
  return (
    <div className="rounded-lg">
      <button className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={() => setMobileOpen(open ? null : id)} aria-expanded={open}>
        <span>{label}</span>
        <span>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="mt-1 space-y-1 rounded-lg bg-neutral-950/60 p-1">
          <Link href={rootHref} className="block rounded px-2 py-1.5 text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={closeAll}>
            {label} home
          </Link>
          {items.map((it) => (
            <Link key={it.href} href={it.href} className="block rounded px-2 py-1.5 text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={closeAll}>
              {it.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function MobileDocs(props: {
  id: string;
  label: string;
  rootHref: string;
  mobileOpen: string | null;
  setMobileOpen: (v: string | null) => void;
  closeAll: () => void;
}) {
  const { id, label, rootHref, mobileOpen, setMobileOpen, closeAll } = props;
  const open = mobileOpen === id;
  const order = ["start", "build", "security", "providers", "onchain", "operate"] as const;
  const sections = order
    .map((sid) => DOCS_SECTIONS.find((s) => s.id === sid))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <div className="rounded-lg">
      <button className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={() => setMobileOpen(open ? null : id)} aria-expanded={open}>
        <span>{label}</span>
        <span>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="mt-1 space-y-2 rounded-lg bg-neutral-950/60 p-1">
          <Link href={rootHref} className="block rounded px-2 py-1.5 text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={closeAll}>
            Docs home
          </Link>
          {sections.map((sec) => (
            <div key={sec.id}>
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{sec.title}</div>
              {sec.items.map((it) => (
                <Link key={it.href} href={it.href} className="block rounded px-2 py-1.5 text-neutral-300 hover:bg-neutral-900 hover:text-white" onClick={closeAll}>
                  {it.title}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
