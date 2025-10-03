// app/contact/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function ContactPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ contact: "Contact" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Contact</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            For press and general inquiries, reach us at <a className="underline underline-offset-4 hover:text-neutral-200" href="mailto:hello@gpynet.com">hello@gpynet.com</a>.
          </p>

          <div className="mt-6 grid max-w-3xl gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm font-medium text-neutral-200">Developers</div>
              <div className="mt-1 text-sm text-neutral-400">Docs, API, and integration questions.</div>
              <div className="mt-3 text-sm">
                <Link className="text-cyan-300 hover:text-cyan-200" href="/docs">Docs</Link>
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <div className="text-sm font-medium text-neutral-200">Providers</div>
              <div className="mt-1 text-sm text-neutral-400">Run a node and earn GPY.</div>
              <div className="mt-3 text-sm">
                <Link className="text-cyan-300 hover:text-cyan-200" href="/providers/join">Join</Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
