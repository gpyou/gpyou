// app/studio/faq/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { usdPerWu } from "@/lib/pricing";
import type { ReactNode } from "react";

const FAQ = (usdPerWu: number): Array<{ q: string; a: ReactNode }> => [
  {
    q: "Do I need an account to try Studio?",
    a: "Not yet. This is a public preview; you can see cost estimates without signing in.",
  },
  {
    q: "How are credits calculated?",
    a: (
      <>
        Each request returns a <code>wu_estimate</code> and
        <code>price_usd</code>. The latter is computed as
        <code>wu_estimate × {usdPerWu.toFixed(4)}</code> USD.
      </>
    ),
  },
  {
    q: "Which file types are supported?",
    a: "PNG and JPEG for uploads; MP4 for short video exports. High-bit-depth formats and WebP are on the roadmap.",
  },
  {
    q: "Is my data used for training?",
    a: "No by default. You can explicitly opt in to share outputs to public galleries or examples.",
  },
  {
    q: "Can I use the API instead?",
    a: "Yes. The API is OpenAI-compatible for text and embeddings, with endpoints for image/video generation planned. Studio sits on top.",
  },
];

export default async function StudioFAQPage() {
  const USD_PER_WU = await usdPerWu();
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ studio: "Studio", faq: "FAQ" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Studio FAQ</h1>

          <div className="mt-6 space-y-4">
            {FAQ(USD_PER_WU).map((item) => (
              <details key={item.q} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <summary className="cursor-pointer text-base font-medium text-neutral-200">
                  {item.q}
                </summary>
                <p className="mt-2 text-neutral-300">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
