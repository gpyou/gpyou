import Link from "next/link";

const BRAND = {
  name: "GPYou Network",
  domain: "gpynet.com",
};

const CARBON = "#0B0C0E";
const COPPER = "#B87333";
const VERDIGRIS = "#2F6F6E";

export default function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t-0 px-6 pb-12 pt-12 text-sm text-neutral-400" style={{ backgroundColor: CARBON }}>
      {/* 1px gradient pinstripe */}
      <div aria-hidden="true" className="h-px w-full" style={{ background: `linear-gradient(90deg, ${COPPER}66, rgba(38,38,38,0.8), ${VERDIGRIS}66)` }} />

      <div className="mx-auto max-w-6xl">
        {/* Top link clusters */}
        <div className="mt-6 grid grid-cols-2 gap-8 md:grid-cols-5">
          {/* Product / Studio */}
          <nav aria-label="Studio" className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Studio</div>
            {/* No "Overview" here; Studio app is discoverable via the items below and the header label */}
            <Link href="/studio/image" className="block hover:text-neutral-200">Image</Link>
            <Link href="/studio/video" className="block hover:text-neutral-200">Video</Link>
            <Link href="/studio/vault" className="block hover:text-neutral-200">Vault</Link>
            <Link href="/studio/gallery" className="block hover:text-neutral-200">Gallery</Link>
            <Link href="/studio/marketplace" className="block hover:text-neutral-200">Marketplace</Link>
            <Link href="/studio/graph" className="block hover:text-neutral-200">Graph (preview)</Link>
            {/* Marketing */}
            <Link href="/studio/presets" className="block hover:text-neutral-200">Presets</Link>
            <Link href="/studio/examples" className="block hover:text-neutral-200">Examples</Link>
            <Link href="/studio/how-it-works" className="block hover:text-neutral-200">How it works</Link>
            <Link href="/studio/faq" className="block hover:text-neutral-200">FAQ</Link>
            <Link href="/studio/changelog" className="block hover:text-neutral-200">Changelog</Link>
          </nav>

          {/* Models */}
          <nav aria-label="Models" className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Models</div>
            <Link href="/models" className="block hover:text-neutral-200">Catalog</Link>
            <Link href="/models/compare" className="block hover:text-neutral-200">Compare</Link>
            <Link href="/models/packs" className="block hover:text-neutral-200">Model Packs</Link>
            <Link href="/benchmarks" className="block hover:text-neutral-200">Benchmarks</Link>
          </nav>

          {/* Providers */}
          <nav aria-label="Providers" className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Providers</div>
            <Link href="/providers" className="block hover:text-neutral-200">Overview</Link>
            <Link href="/providers/join" className="block hover:text-neutral-200">Join</Link>
            <Link href="/providers/earnings-calculator" className="block hover:text-neutral-200">Earnings calculator</Link>
            <Link href="/providers/download" className="block hover:text-neutral-200">Download</Link>
            <Link href="/providers/faq" className="block hover:text-neutral-200">FAQ</Link>
          </nav>

          {/* Docs */}
          <nav aria-label="Docs" className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Docs</div>
            <Link href="/docs/quickstart" className="block hover:text-neutral-200">Quickstart</Link>
            <Link href="/docs/api-reference" className="block hover:text-neutral-200">API Reference</Link>
            <Link href="/docs/security" className="block hover:text-neutral-200">Security</Link>
            <Link href="/docs/providers" className="block hover:text-neutral-200">Provider Docs</Link>
            <Link href="/docs/onchain" className="block hover:text-neutral-200">On-Chain & GPY</Link>
          </nav>

          {/* Company */}
          <nav aria-label="Company" className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Company</div>
            <Link href="/about" className="block hover:text-neutral-200">About</Link>
            <Link href="/contact" className="block hover:text-neutral-200">Contact</Link>
            <Link href="/network" className="block hover:text-neutral-200">Network</Link>
            <Link href="/status" className="block hover:text-neutral-200">Status</Link>
            <Link href="/pricing" className="block hover:text-neutral-200">Pricing</Link>
            <Link href="/blog" className="block hover:text-neutral-200">Blog</Link>
            <Link href="/investors" className="block hover:text-neutral-200">Investors</Link>
          </nav>
        </div>

        {/* Divider */}
        <div className="mx-auto my-6 h-px max-w-5xl bg-neutral-900/80" />

        {/* Legal cluster */}
        <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
          <Link href="/legal" className="hover:text-neutral-200">Legal</Link>
          <Link href="/legal/terms" className="hover:text-neutral-200">Terms</Link>
          <Link href="/legal/privacy" className="hover:text-neutral-200">Privacy</Link>
          <Link href="/legal/security" className="hover:text-neutral-200">Security</Link>
          <Link href="/legal/acceptable-use" className="hover:text-neutral-200">Acceptable Use</Link>
          <Link href="/legal/dpa" className="hover:text-neutral-200">DPA</Link>
          <Link href="/legal/compliance" className="hover:text-neutral-200">Compliance</Link>
        </nav>

        {/* Bottom small print */}
        <div className="mt-6 flex flex-col items-center justify-between gap-3 text-center md:flex-row md:text-left">
          <div>© {year} {BRAND.name}. All rights reserved.</div>
          <div className="text-neutral-500">
            Built for simplicity and privacy.{" "}
            <Link href="/" className="underline underline-offset-4 hover:text-neutral-200">
              {BRAND.domain}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
