// ===== File: app/docs/_nav.ts
// Centralized data to auto-populate the Docs index (and future sidebars).

export type DocCard = {
  href: string;
  title: string;
  desc: string;
  badge?: string;
  external?: boolean; // for links outside /docs
};

export type DocSection = {
  id: string;
  title: string;
  items: DocCard[];
};

export const DOCS_UPDATED = "August 26, 2025";

export const API_CALLOUT = {
  baseUrl: "https://api.gpynet.com",
  authHeader: "Authorization: Bearer <project_key>",
  note:
    "Optional content logging is off by default. Configure via API headers or project settings.",
  headersHref: "/docs/api-reference/headers",
};

export const DOCS_SECTIONS: DocSection[] = [
  {
    id: "start",
    title: "Start",
    items: [
      {
        href: "/docs/quickstart",
        title: "API Quickstart",
        desc:
          "Point your existing OpenAI client to GPYou. Base URL, auth header, streaming, JSON mode.",
        badge: "Start here",
      },
      {
        href: "/playground",
        title: "Playground",
        desc: "Try models in the browser before integrating.",
        external: true,
      },
    ],
  },
  {
    id: "build",
    title: "Build with the API",
    items: [
      {
        href: "/docs/api-reference/chat-completions",
        title: "Chat Completions",
        desc: "OpenAI-compatible messages format with function/tool calling.",
      },
      {
        href: "/docs/api-reference/embeddings",
        title: "Embeddings",
        desc: "Fast vector embeddings for RAG, search, and clustering.",
      },
      {
        href: "/docs/api-reference/rate-limits",
        title: "Rate Limits",
        desc: "Per-project RPM/TPM quotas, burst behavior, and requesting increases.",
      },
      {
        href: "/docs/api-reference/headers",
        title: "API Headers",
        desc: "Project key, logging controls, idempotency, and tracing.",
      },
      {
        href: "/docs/api-reference/webhooks",
        title: "Webhooks",
        desc: "Usage receipts, async callbacks, signature verification.",
      },
      {
        href: "/docs/api-reference/errors",
        title: "Errors",
        desc: "Standardized codes, retry guidance, and timeouts.",
      },
    ],
  },
  {
    id: "security",
    title: "Security",
    items: [
      {
        href: "/docs/security/data-retention",
        title: "Data retention",
        desc: "Content logging, retention windows, deletion & backups.",
      },
      {
        href: "/docs/security/key-scopes-allowlists",
        title: "Key scopes & allowlists",
        desc: "Least privilege via scopes, model/origin/IP allowlists.",
      },
    ],
  },
  {
    id: "providers",
    title: "Run as a Provider",
    items: [
      {
        href: "/docs/providers/overview",
        title: "Overview",
        desc: "How providing works: jobs, receipts, and quality scores.",
      },
      {
        href: "/docs/providers/install",
        title: "Install",
        desc: "One-line Docker run. Register, authorize, verify.",
      },
      {
        href: "/docs/providers/hardware-requirements",
        title: "Hardware",
        desc: "GPUs, VRAM tiers, storage, and network notes.",
      },
      {
        href: "/docs/providers/payouts",
        title: "Payouts",
        desc: "How metered tokens become USD/GPY payouts.",
      },
      {
        href: "/docs/providers/reputation-quality",
        title: "Reputation & Quality",
        desc: "Uptime, cache hit rate, proof-of-inference sampling.",
      },
      {
        href: "/docs/providers/troubleshooting",
        title: "Troubleshooting",
        desc: "Common fixes, logs, and diagnostics commands.",
      },
    ],
  },
  {
    id: "onchain",
    title: "On-Chain & GPY",
    items: [
      {
        href: "/docs/onchain",
        title: "On-Chain Overview",
        desc: "From signed receipts to weekly Merkle claims.",
      },
      {
        href: "/docs/onchain/gpy-token",
        title: "GPY Token",
        desc: "Network token purpose and earning disclosures.",
      },
      {
        href: "/docs/onchain/staking-slashing",
        title: "Staking & Slashing",
        desc: "Provider bond, health checks, and penalties.",
      },
      {
        href: "/docs/onchain/merkle-payouts",
        title: "Merkle Payouts",
        desc: "Claim proofs, windows, and dispute flow.",
      },
      {
        href: "/docs/onchain/emissions",
        title: "Emissions",
        desc: "Schedules and work-rewards methodology.",
      },
      {
        href: "/docs/onchain/governance-roadmap",
        title: "Governance Roadmap",
        desc: "How protocol change proposals roll out.",
      },
    ],
  },
  {
    id: "operate",
    title: "Operate & Compliance",
    items: [
      {
        href: "/status",
        title: "Status",
        desc: "Live availability and incidents.",
        external: true,
      },
      {
        href: "/changelog",
        title: "Changelog",
        desc: "What’s new and improved.",
        external: true,
      },
      {
        href: "/legal",
        title: "Legal",
        desc: "Terms, Privacy, DPA, AUP, U.S. compliance.",
        external: true,
      },
      {
        href: "/pricing",
        title: "Pricing",
        desc: "Per-token pricing and plans.",
        external: true,
      },
    ],
  },
];
