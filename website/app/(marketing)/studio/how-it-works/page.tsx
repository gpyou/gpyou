// app/studio/how-it-works/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";

export const metadata = {
  title: "How Studio Works — GPYou",
  description: "A quick tour from preset selection to streamed results and saving to your Vault.",
};

export default function StudioHowItWorksPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-5xl">
          <Breadcrumbs overrides={{ studio: "Studio", "how-it-works": "How it works" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">How Studio works</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Studio is a zero-setup layer on top of the GPYou Network. Pick a preset, see a credit estimate, run, and stream the result.
          </p>

          <div className="mt-6 space-y-4">
            {[
              { t: "1) Pick a preset", d: "Choose from image and video presets. Estimates and latency hints appear before you run." },
              { t: "2) Configure inputs", d: "Add text prompts, reference images, or masks for inpainting. No uploads leave your browser until you press Run." },
              { t: "3) Credit estimate", d: "A local estimate helps you budget. When wired up, this will come from live pricing per region." },
              { t: "4) Run & stream", d: "We route the job to a healthy provider near you. You see progressive previews for supported presets." },
              { t: "5) Save & remix", d: "Save to your Vault, duplicate settings, and iterate with small changes." },
              { t: "Privacy", d: "Studio is private by default. When you opt to publish, only then do items appear in public galleries." },
            ].map((s) => (
              <div key={s.t} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-base font-medium text-neutral-200">{s.t}</div>
                <p className="mt-1 text-sm text-neutral-300">{s.d}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-dashed border-neutral-800 p-6 text-sm text-neutral-400">
            <div className="mb-2 font-medium text-neutral-300">Pipeline diagram (placeholder)</div>
            <div className="h-32 rounded-xl bg-neutral-950" />
          </div>
        </div>
      </section>
    </main>
  );
}
