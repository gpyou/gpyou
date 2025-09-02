export type PostMeta = {
  slug: string;
  title: string;
  summary: string;
  date: string; // ISO 8601 date
};

export const POSTS: readonly PostMeta[] = [
  {
    slug: "hello-gpyou",
    title: "Hello, GPYou",
    summary: "Why we are building a decentralized, OpenAI-compatible inference network.",
    date: "2025-08-20",
  },
];

export function getPostBySlug(slug: string): PostMeta | undefined {
  return POSTS.find((p) => p.slug === slug);
}

