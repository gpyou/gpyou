import Link from "next/link";
import {
  Wand2,
  Code2,
  Cpu,
  Sparkles,
  Gauge,
  ReceiptText,
  ShieldCheck,
  CreditCard,
  Network,
  BarChart3,
} from "lucide-react";
import Pill from "../components/ui/Pill";
import CTA from "../components/ui/CTA";
import PrimaryCTA from "../components/ui/PrimaryCTA";
import PersonaTabs from "../components/PersonaTabs";
import NetworkMetrics from "../components/NetworkMetrics";

export default function HomePage() {

  return (
    <main className="min-h-screen bg-black text-neutral-100">
      {/* HERO */}
      <section className="px-6 pt-14 pb-10 md:pt-24">
        <div className="mx-auto max-w-6xl">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
                Create with Studio. Build with the API.
              </h1>
              <p className="mt-4 max-w-xl text-neutral-300">
                GPYou runs on a global network of independent GPUs. Use the
                zero-setup <span className="font-medium">Studio</span> for images and short video, or
                point your existing OpenAI client to our <span className="font-medium">compatible API</span> —
                private by default and fairly priced.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <PrimaryCTA href="/studio">
                  <Wand2 className="mr-2 h-4 w-4" /> Try Studio
                </PrimaryCTA>
                <CTA href="/auth/register">
                  <Code2 className="mr-2 h-4 w-4" /> Get API key
                </CTA>
                <CTA href="/providers/join">
                  <Cpu className="mr-2 h-4 w-4" /> Become a provider
                </CTA>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Pill>
                  <Sparkles className="h-3.5 w-3.5" /> Sponsored credits for new users
                </Pill>
                <Pill>
                  <ReceiptText className="h-3.5 w-3.5" /> Signed usage receipts
                </Pill>
                <Pill>
                  <ShieldCheck className="h-3.5 w-3.5" /> Privacy by default
                </Pill>
              </div>
            </div>
            {/* Right card: mode switcher */}
            <PersonaTabs />
          </div>
        </div>
      </section>

      {/* Live-ish network glance (replace with real API later) */}
      <section className="px-6 py-10">
        <div className="mx-auto max-w-6xl">
          <div className="mb-4 flex items-center gap-2">
            <Network className="h-4 w-4 text-neutral-400" />
            <div className="text-sm font-medium text-neutral-300">Network at a glance</div>
          </div>
          <NetworkMetrics />
          <p className="mt-3 text-xs text-neutral-500">
            These numbers will hydrate from the public metrics API. For now, visit <Link href="/network" className="underline">Network</Link> and <Link href="/status" className="underline">Status</Link>.
          </p>
        </div>
      </section>

      {/* How it works */}
      <section className="px-6 py-12">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
          <h2 className="text-2xl font-semibold">How GPYou works</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            {[
              {
                icon: ShieldCheck,
                title: "Sign in",
                desc: "Email magic link or OAuth. No keys needed for Studio.",
              },
              {
                icon: CreditCard,
                title: "Add credits",
                desc: "Buy a pack (or start with sponsored credits).",
              },
              {
                icon: Wand2,
                title: "Create or integrate",
                desc: "Use Studio for images/video, or switch your API base URL.",
              },
              {
                icon: ReceiptText,
                title: "Verified receipts",
                desc: "Every job emits a signed usage receipt.",
              },
            ].map(({ icon: I, title, desc }) => (
              <div key={title} className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
                <I className="h-5 w-5 text-neutral-300" />
                <div className="mt-3 text-base font-medium">{title}</div>
                <div className="mt-1 text-sm text-neutral-400">{desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Feature blocks */}
      <section className="px-6 pb-20">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <div className="flex items-center gap-2">
              <Wand2 className="h-5 w-5" />
              <h3 className="text-xl font-semibold">Studio highlights</h3>
            </div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>Text→Image, Image→Image, Inpaint, Upscale 2×/4×, Short video</li>
              <li>Live credit estimate & latency hint before you run</li>
              <li>Streaming previews, Save to Vault, Download or Remix</li>
              <li>Region-aware scheduling for snappy results</li>
            </ul>
            <div className="mt-4 flex gap-3">
              <PrimaryCTA href="/studio"><Wand2 className="mr-2 h-4 w-4"/>Open Studio</PrimaryCTA>
              <CTA href="/pricing"><BarChart3 className="mr-2 h-4 w-4"/>Pricing</CTA>
            </div>
          </div>
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <div className="flex items-center gap-2">
              <Code2 className="h-5 w-5" />
              <h3 className="text-xl font-semibold">Developer API</h3>
            </div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-300">
              <li>OpenAI-compatible endpoints (chat, embeddings)</li>
              <li>Drop-in: change base URL, keep your client & tools</li>
              <li>Receipts & usage logs you can export (CSV/JSON)</li>
              <li>Fair pricing with transparent rate limits</li>
            </ul>
            <div className="mt-4 flex gap-3">
              <PrimaryCTA href="/docs/quickstart"><Code2 className="mr-2 h-4 w-4"/>API Quickstart</PrimaryCTA>
              <CTA href="/playground"><Gauge className="mr-2 h-4 w-4"/>Playground</CTA>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTAs */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 text-center">
          <h3 className="text-xl font-semibold">Ready to try GPYou?</h3>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-neutral-400">
            Start in the browser with Studio or integrate in minutes with the API. Providers can start earning by
            running a node. Investors can explore live network health and on‑chain docs.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <PrimaryCTA href="/studio"><Wand2 className="mr-2 h-4 w-4"/>Try Studio</PrimaryCTA>
            <CTA href="/auth/register"><Code2 className="mr-2 h-4 w-4"/>Get API key</CTA>
            <CTA href="/providers/join"><Cpu className="mr-2 h-4 w-4"/>Become a provider</CTA>
            <CTA href="/network"><Network className="mr-2 h-4 w-4"/>Investor view</CTA>
          </div>
          <p className="mt-4 text-xs text-neutral-500">
            Billing is USD credits via Stripe. Providers earn payouts for verifiable work; GPY may be used for on‑chain settlements and rewards where applicable.
          </p>
        </div>
      </section>
    </main>
  );
}
