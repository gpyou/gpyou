import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { MODELS, PACKS } from "../../_data";

type Params = { params: { packId: string } };

export default function PackDetailsPage({ params }: Params) {
  const id = decodeURIComponent(params.packId);
  const pack = PACKS.find((p) => p.id === id);

  if (!pack) {
    return (
      <main className="min-h-screen bg-neutral-950 text-neutral-100">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h1 className="text-2xl font-semibold">Pack not found</h1>
          <p className="mt-2 text-neutral-300">Check the URL or return to the <Link href="/models/packs" className="text-cyan-300 hover:text-cyan-200">registry</Link>.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="sticky top-0 z-40 backdrop-blur supports-[backdrop-filter]:bg-neutral-950/70 bg-neutral-950/90 border-b border-neutral-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-semibold tracking-tight">GPYou Network</Link>
          <nav className="hidden gap-6 text-sm md:flex">
            <Link href="/playground" className="text-neutral-300 hover:text-white">Playground</Link>
            <Link href="/pricing" className="text-neutral-300 hover:text-white">Pricing</Link>
            <Link href="/docs" className="text-neutral-300 hover:text-white">Docs</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <Breadcrumbs
          items={[
            { href: "/", label: "Home" },
            { href: "/models", label: "Models" },
            { href: "/models/packs", label: "Packs" },
            { href: `/models/packs/${encodeURIComponent(id)}`, label: "Manifest" },
          ]}
        />

        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{pack.title}</h1>
        <p className="mt-2 text-sm text-neutral-400">{pack.id}</p>
        <p className="mt-3 text-neutral-300">{pack.blurb}</p>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2 rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
            <div className="text-sm text-neutral-400">Included Models</div>
            <ul className="mt-2 space-y-2">
              {pack.includes.map((slug) => {
                const m = MODELS.find((x) => x.slug === slug)!;
                return (
                  <li key={slug} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-medium">{m.displayName}</div>
                        <div className="text-xs text-neutral-400">{m.repo}</div>
                      </div>
                      <Link href={`/models/${m.slug}`} className="text-sm text-cyan-300 hover:text-cyan-200">
                        View →
                      </Link>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {m.paramsLabel ? (
                        <span className="rounded bg-neutral-800 px-2 py-0.5">{m.paramsLabel}</span>
                      ) : m.paramsB ? (
                        <span className="rounded bg-neutral-800 px-2 py-0.5">{m.paramsB}B</span>
                      ) : null}
                      {m.contextTokens && (
                        <span className="rounded bg-neutral-800 px-2 py-0.5">
                          {Intl.NumberFormat().format(m.contextTokens)} ctx
                        </span>
                      )}
                      <span className="rounded bg-neutral-800 px-2 py-0.5">{m.license}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-900 bg-neutral-900/40 p-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-neutral-400">Est. size</div>
                <div className="mt-1">{pack.estSizeGB} GB</div>
              </div>
              <div>
                <div className="text-neutral-400">Regions</div>
                <div className="mt-1">{pack.regions.join(", ")}</div>
              </div>
              <div>
                <div className="text-neutral-400">Version</div>
                <div className="mt-1">{pack.version}</div>
              </div>
              <div>
                <div className="text-neutral-400">Updated</div>
                <div className="mt-1">{pack.updatedAt}</div>
              </div>
            </div>

            {pack.notes && (
              <div className="mt-4 text-xs text-neutral-400">
                {pack.notes}
              </div>
            )}

            <div className="mt-6">
              <Link href="/models" className="text-sm text-cyan-300 hover:text-cyan-200">← Back to Models</Link>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
