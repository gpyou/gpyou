// app/blog/[slug]/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { getPostBySlug } from "../posts";

type Props = { params: { slug: string } };

export const generateMetadata = ({ params }: Props): Metadata => {
  const { slug } = params;
  const post = getPostBySlug(slug);
  const humanTitle = slug
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const titleText = post?.title ?? humanTitle;
  const descText = post?.summary ?? `Read ${titleText} on the GPYou blog.`;
  const date = post?.date;
  const url = `/blog/${slug}`;
  const image = "/social/og-20250826.png";
  const fullTitle = `${titleText} — Blog — GPYou`;

  return {
    title: `${titleText} — Blog`,
    description: descText,
    alternates: { canonical: url },
    openGraph: {
      title: fullTitle,
      description: descText,
      url,
      type: "article",
      publishedTime: date,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: descText,
      images: [image],
    },
  };
};

export default function BlogPostPage({ params }: Props) {
  const { slug } = params;
  const post = getPostBySlug(slug);
  const title = post?.title ?? slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const date = post?.date;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-3xl">
          <Breadcrumbs overrides={{ blog: "Blog", [slug]: title }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">{title}</h1>
          {date ? (
            <div className="mt-1 text-xs text-neutral-500">{new Date(date).toUTCString()}</div>
          ) : null}

          <div className="prose prose-invert mt-6 max-w-none">
            <p>This is a placeholder post. Wire to MDX or your CMS when ready.</p>
            <p>GPYou delivers an OpenAI-compatible API and a no-setup Studio on a decentralized GPU network.</p>
          </div>

          <div className="mt-8 text-sm text-neutral-300">
            <Link href="/blog" className="text-cyan-300 hover:text-cyan-200">← Back to Blog</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
