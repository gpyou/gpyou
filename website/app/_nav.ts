// ===== File: app/_nav.ts
// Main-site navigation config (separate from app/docs/_nav.ts).
// No hooks, no runtime logic — just data.

export type NavLink = {
  label: string;
  href: string;
  external?: boolean;
  badge?: string;
};

export type NavItem = {
  label: string;
  href?: string;
  badge?: string;
  audience?: "studio" | "dev" | "provider" | "investor" | "network" | "legal" | "account";
  children?: NavLink[];
};

export const NAV_UPDATED = "August 29, 2025";

// Primary (desktop)
export const PRIMARY_NAV: NavItem[] = [
  {
    label: "Studio",
    href: "/studio",
    audience: "studio",
    // App surfaces first (no "Overview"); then marketing pages
    children: [
      // App
      { label: "Image", href: "/studio/image" },
      { label: "Video", href: "/studio/video" },
      { label: "Vault", href: "/studio/vault" },
      { label: "Gallery", href: "/studio/gallery" },
      { label: "Marketplace", href: "/studio/marketplace", badge: "preview" },
      { label: "Graph", href: "/studio/graph", badge: "preview" },
      // Marketing
      { label: "Presets", href: "/studio/presets" },
      { label: "Examples", href: "/studio/examples" },
      { label: "How it works", href: "/studio/how-it-works" },
      { label: "FAQ", href: "/studio/faq" },
      { label: "Changelog", href: "/studio/changelog" },
    ],
  },
  {
    label: "API",
    audience: "dev",
    children: [
      { label: "Playground", href: "/playground" },
      { label: "Quickstart", href: "/docs/quickstart" },
      { label: "API Reference", href: "/docs/api-reference" },
      { label: "Models", href: "/models" },
      { label: "Compare Models", href: "/models/compare" },
      { label: "Webhooks", href: "/docs/api-reference/webhooks" },
      { label: "Security", href: "/docs/security" },
      { label: "Headers", href: "/docs/api-reference/headers" },
      { label: "Rate Limits", href: "/docs/api-reference/rate-limits" },
      { label: "Errors", href: "/docs/api-reference/errors" },
    ],
  },
  {
    label: "Providers",
    href: "/providers",
    audience: "provider",
    children: [
      { label: "Dashboard", href: "/providers/dashboard" },
      { label: "Overview", href: "/providers" },
      { label: "Join", href: "/providers/join" },
      { label: "Earnings calculator", href: "/providers/earnings-calculator" },
      { label: "Download", href: "/providers/download" },
      { label: "FAQ", href: "/providers/faq" },
      { label: "Docs: Overview", href: "/docs/providers/overview" },
      { label: "Docs: Install", href: "/docs/providers/install" },
      { label: "Docs: Hardware", href: "/docs/providers/hardware-requirements" },
      { label: "Docs: Payouts", href: "/docs/providers/payouts" },
      { label: "Docs: Reputation", href: "/docs/providers/reputation-quality" },
      { label: "Docs: Troubleshooting", href: "/docs/providers/troubleshooting" },
    ],
  },
  {
    label: "Investors",
    href: "/investors",
    audience: "investor",
    children: [
      { label: "Overview", href: "/investors" },
      { label: "Token", href: "/investors/token" },
      { label: "Compliance", href: "/investors/compliance" },
      { label: "FAQ", href: "/investors/faq" },
      { label: "Network", href: "/network" },
      { label: "Status", href: "/status" },
    ],
  },
  {
    label: "Pricing",
    href: "/pricing",
    children: [
      { label: "Plans & Rates", href: "/pricing" },
      { label: "Cost Calculator", href: "/pricing/calculator" },
    ],
  },
  {
    label: "Network",
    href: "/network",
    audience: "network",
    children: [
      { label: "Overview", href: "/network" },
      { label: "Map", href: "/network/map" },
      { label: "Latency", href: "/network/latency" },
      { label: "Status", href: "/status" },
    ],
  },
  {
    label: "Dashboard",
    href: "/dashboard",
    audience: "account",
    children: [
      { label: "Overview", href: "/dashboard" },
      { label: "Projects", href: "/dashboard/projects" },
      { label: "New Project", href: "/dashboard/projects/new" },
      { label: "Billing", href: "/dashboard/billing" },
      { label: "Receipts", href: "/dashboard/receipts" },
      { label: "On-chain Payouts", href: "/dashboard/onchain/payouts" },
      { label: "Emissions", href: "/dashboard/onchain/emissions" },
    ],
  },
  {
    label: "Docs",
    href: "/docs",
    children: [
      { label: "Quickstart", href: "/docs/quickstart" },
      { label: "API Reference", href: "/docs/api-reference" },
      { label: "Providers", href: "/docs/providers/overview" },
      { label: "On-Chain & GPY", href: "/docs/onchain" },
      { label: "Security", href: "/docs/security" },
      { label: "Data Retention", href: "/docs/security/data-retention" },
      { label: "Key Scopes & Allowlists", href: "/docs/security/key-scopes-allowlists" },
    ],
  },
];

// Calls to action (right-aligned)
export const CTAS: NavLink[] = [
  { label: "Try Studio", href: "/studio" },
  { label: "Get API Key", href: "/auth/register" },
  { label: "Become a Provider", href: "/providers/join" },
];

// Small auxiliary links (right side)
export const AUX_NAV: NavLink[] = [
  { label: "Status", href: "/status" },
  { label: "Changelog", href: "/studio/changelog" },
  { label: "Blog", href: "/blog" },
];

// Mobile convenience export
export const MOBILE_NAV = {
  sections: PRIMARY_NAV,
  ctas: CTAS,
  aux: AUX_NAV,
} as const;
