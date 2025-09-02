// app/studio/changelog/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Entry = { date: string; title: string; items: string[] };

const ENTRIES: Entry[] = [
  {
    date: "2025-08-27",
    title: "Public preview pages",
    items: [
      "Studio marketing, Presets, Examples, How-it-works, FAQ, Changelog.",
      "All content static with mocked estimates; no backend required.",
    ],
  },
  {
    date: "2025-08-20",
    title: "Initial Studio scaffolding",
    items: ["Internal preset catalog defined; UI shells created for presets and examples."],
  },
];

export default function StudioChangelogPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-5xl">
          <Breadcrumbs overrides={{ studio: "Studio", changelog: "Changelog" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Changelog</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">What changed in Studio. Entries below are demo content.</p>

          <div className="mt-6 space-y-4">
            {ENTRIES.map((e) => (
              <article key={e.title} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-xs text-neutral-500">{new Date(e.date).toUTCString()}</div>
                <h2 className="mt-1 text-base font-medium text-neutral-200">{e.title}</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300">
                  {e.items.map((it, i) => <li key={i}>{it}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
