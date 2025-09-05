// app/studio/presets/[presetId]/page.tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { getPresetById, getPresetIds } from "../../_presets";

type Params = { presetId: string };

export const dynamicParams = false;

export async function generateStaticParams() {
  return getPresetIds().map((presetId) => ({ presetId }));
}

export async function generateMetadata({ params }: { params: Params }) {
  const preset = getPresetById(params.presetId);
  if (!preset) return {};
  return {
    title: `${preset.name} — Studio Preset — GPYou`,
    description: preset.desc,
  };
}

export default function PresetDetailPage({ params }: { params: Params }) {
  const preset = getPresetById(params.presetId);
  if (!preset) return notFound();

  const pill = (txt: string) => (
    <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs text-neutral-200">{txt}</span>
  );

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", presets: "Presets", [preset.id]: preset.name }} />

          {/* Hero */}
          <div className="mt-4 flex flex-col gap-6 lg:flex-row">
            <div className="flex-1">
              <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{preset.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {pill(preset.category)}
                {pill(preset.workload === "image" ? "Image" : "Video")}
              </div>
              <p className="mt-3 max-w-2xl text-neutral-300">{preset.desc}</p>

              <div className="mt-4 flex gap-3">
                <Link
                  href={`/studio?preset=${encodeURIComponent(preset.id)}`}
                  className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/15"
                >
                  Open in Studio
                </Link>
                <Link
                  href="/studio/examples"
                  className="rounded-xl border border-neutral-700 px-4 py-2 text-sm hover:border-neutral-600"
                >
                  See examples
                </Link>
              </div>
            </div>

            <div className="h-48 flex-1 rounded-2xl border border-neutral-800 bg-neutral-900/40 lg:h-64" />
          </div>

          {/* Parameters */}
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Defaults</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-neutral-500">Resolution</div>
                  <div>{preset.defaults.resolution}</div>
                </div>
                {"steps" in preset.defaults && (
                  <div>
                    <div className="text-neutral-500">Steps</div>
                    <div>{preset.defaults.steps}</div>
                  </div>
                )}
                {"guidance" in preset.defaults && (
                  <div>
                    <div className="text-neutral-500">Guidance</div>
                    <div>{preset.defaults.guidance}</div>
                  </div>
                )}
                {"seed" in preset.defaults && (
                  <div>
                    <div className="text-neutral-500">Seed</div>
                    <div>{preset.defaults.seed}</div>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Estimate</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-neutral-500">Credits</div>
                  <div>{preset.estCredits.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-neutral-500">Runtime</div>
                  <div>{preset.estRuntimeSec} s</div>
                </div>
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                Estimates use the API&apos;s <code>price_usd</code> field; regional pricing may adjust later.
              </p>
            </div>

            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
              <h2 className="text-base font-semibold">Good for</h2>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-neutral-300">
                {(preset.tips ?? ["Quick iteration", "Shareable results"]).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Examples */}
          <div className="mt-8">
            <h2 className="text-base font-semibold">Prompt examples</h2>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {preset.examples.map((ex) => (
                <article key={ex.title} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                  <div className="text-sm font-medium text-neutral-200">{ex.title}</div>
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed text-neutral-200">
                    <code>{ex.prompt}</code>
                  </pre>
                  {ex.note && <p className="mt-2 text-xs text-neutral-500">{ex.note}</p>}
                </article>
              ))}
            </div>
          </div>

          {/* API */}
          <div className="mt-8 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold">API (preview)</h2>
            <p className="mt-1 text-sm text-neutral-300">
              The API is OpenAI-compatible. When image/video endpoints are live, you will be able to call this preset by id.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs leading-relaxed text-neutral-200">
              <code>{`curl -X POST "$BASE_URL/v1/images/generations" \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "preset": "${preset.id}",
    "prompt": "<your prompt here>",
    "resolution": "${preset.defaults.resolution}"
  }'`}</code>
            </pre>
            <div className="mt-2 text-xs text-neutral-500">
              Replace <span className="font-mono">$BASE_URL</span> and <span className="font-mono">$API_KEY</span> with your values. This is a placeholder example.
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
