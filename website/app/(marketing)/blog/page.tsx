// app/blog/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { POSTS } from "./posts";

export const generateMetadata = (): Metadata => {
  const title = "Blog";
  const fullTitle = "Blog — GPYou";
  const description = "Updates and announcements from the GPYou Network.";
  const url = "/blog";
  const image = "/social/og-20250826.png";
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: fullTitle,
      description,
      url,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [image],
    },
  };
};

export default function BlogIndexPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ blog: "Blog" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Blog</h1>

          <div className="mt-6 space-y-4">
            {POSTS.map((p) => (
              <article key={p.slug} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <h2 className="text-base font-semibold">
                  <Link href={`/blog/${p.slug}`} className="text-cyan-300 hover:text-cyan-200">{p.title}</Link>
                </h2>
                <div className="mt-1 text-xs text-neutral-500">{new Date(p.date).toUTCString()}</div>
                <p className="mt-2 text-sm text-neutral-300">{p.summary}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
