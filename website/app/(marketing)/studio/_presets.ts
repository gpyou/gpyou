// app/studio/_presets.ts

export type Workload = "image" | "video";
export type Category =
  | "Photoreal"
  | "Portrait"
  | "Product"
  | "Illustration"
  | "Anime"
  | "Logo"
  | "Inpainting"
  | "Upscale"
  | "Video";

export const CATEGORY_ORDER: Category[] = [
  "Photoreal",
  "Portrait",
  "Product",
  "Illustration",
  "Anime",
  "Logo",
  "Inpainting",
  "Upscale",
  "Video",
];

export const WORKLOAD_ORDER: Workload[] = ["image", "video"];

export type PresetExample = {
  title: string;
  prompt: string;
  note?: string;
};

export type Preset = {
  id: string; // URL slug
  name: string; // Display name
  category: Category;
  workload: Workload;
  desc: string;
  estCredits: number; // mocked credit estimate
  estRuntimeSec: number; // mocked runtime
  defaults: {
    resolution: string; // e.g., "1024x1024"
    steps?: number;
    guidance?: number;
    seed?: string; // e.g., "random"
  };
  examples: PresetExample[];
  tips?: string[];
};

export const STUDIO_PRESETS: Preset[] = [
  {
    id: "photo-lite",
    name: "Photoreal Lite",
    category: "Photoreal",
    workload: "image",
    desc: "Fast photoreal base for concepting.",
    estCredits: 0.08,
    estRuntimeSec: 9,
    defaults: { resolution: "1024x1024", steps: 25, guidance: 3.5, seed: "random" },
    examples: [
      {
        title: "Modern kitchen",
        prompt:
          "ultra wide photo of a modern kitchen with warm under-cabinet lights, marble counters, depth of field, high dynamic range",
      },
    ],
    tips: [
      "Lower steps (20–28) keep results crisp and inexpensive.",
      "Slight negative prompts help avoid over-sharpening.",
    ],
  },
  {
    id: "portrait-plus",
    name: "Portrait+",
    category: "Portrait",
    workload: "image",
    desc: "Face-aware portrait generation.",
    estCredits: 0.12,
    estRuntimeSec: 12,
    defaults: { resolution: "768x1024", steps: 30, guidance: 4.0, seed: "random" },
    examples: [
      {
        title: "Outdoor portrait",
        prompt:
          "natural light portrait in a park at golden hour, subtle rim light, 85mm bokeh, skin texture preserved, shallow depth of field",
      },
    ],
    tips: ["Use 768×1024 for pleasing facial proportions.", "Keep guidance in the 3.5–5.0 range."],
  },
  {
    id: "product-studio",
    name: "Product Studio",
    category: "Product",
    workload: "image",
    desc: "Shadow-aware product shots for e-commerce.",
    estCredits: 0.10,
    estRuntimeSec: 10,
    defaults: { resolution: "1024x1024", steps: 26, guidance: 3.0, seed: "random" },
    examples: [
      {
        title: "Shoes on acrylic",
        prompt:
          "white sneakers on glossy acrylic platform, soft shadow, studio backdrop gradient teal to blue, high detail, catalog ready",
      },
    ],
    tips: ["Avoid complex backgrounds for cleaner edges.", "Use Upscale 4× for hero shots."],
  },
  {
    id: "illustrator",
    name: "Illustrator",
    category: "Illustration",
    workload: "image",
    desc: "Clean linework with bold shapes.",
    estCredits: 0.08,
    estRuntimeSec: 8,
    defaults: { resolution: "1024x1024", steps: 22, guidance: 2.5, seed: "random" },
    examples: [
      {
        title: "Poster style",
        prompt:
          "minimalist travel poster of a coastal cliff at sunrise, bold geometric shapes, screenprint style, limited color palette",
      },
    ],
    tips: ["Lower guidance for flatter, graphic looks.", "Keep steps ≤24 for crisp edges."],
  },
  {
    id: "anime-film",
    name: "Anime Film",
    category: "Anime",
    workload: "image",
    desc: "Modern anime look with soft shading and glow.",
    estCredits: 0.09,
    estRuntimeSec: 9,
    defaults: { resolution: "1024x576", steps: 24, guidance: 3.0, seed: "random" },
    examples: [
      {
        title: "Neon street",
        prompt:
          "nighttime rainy street in Tokyo, neon reflections, anime style, soft glow, cinematic angle",
      },
    ],
  },
  {
    id: "logo-mark",
    name: "Logo Mark",
    category: "Logo",
    workload: "image",
    desc: "Flat vector-style marks and icons.",
    estCredits: 0.06,
    estRuntimeSec: 7,
    defaults: { resolution: "1024x1024", steps: 18, guidance: 2.0, seed: "random" },
    examples: [
      {
        title: "Mascot mark",
        prompt:
          "friendly otter mascot, flat vector mark, simple shapes, unmistakable silhouette, minimal colors",
      },
    ],
    tips: ["Keep prompts concise and shape-oriented.", "Avoid photoreal terms."],
  },
  {
    id: "inpaint-precision",
    name: "Inpaint Precision",
    category: "Inpainting",
    workload: "image",
    desc: "Fix or replace regions with masks.",
    estCredits: 0.10,
    estRuntimeSec: 11,
    defaults: { resolution: "1024x1024", steps: 28, guidance: 3.0, seed: "random" },
    examples: [
      {
        title: "Remove object",
        prompt:
          "remove the person on the left; fill with matching background texture and natural shadow",
      },
    ],
    tips: ["Feather mask edges slightly for seamless blends."],
  },
  {
    id: "upscale-4x",
    name: "Upscale 4×",
    category: "Upscale",
    workload: "image",
    desc: "Detail-preserving 2×/4× upscaler.",
    estCredits: 0.05,
    estRuntimeSec: 6,
    defaults: { resolution: "—", steps: 0, guidance: 0, seed: "—" },
    examples: [
      {
        title: "Product hero",
        prompt:
          "upscale the provided image to 4× maintaining edge clarity and subtle texture",
      },
    ],
    tips: ["Best used after Product Studio or Photoreal Lite."],
  },
  {
    id: "svd-quick",
    name: "Short Video (Quick)",
    category: "Video",
    workload: "video",
    desc: "Text→Video, about 2–4 seconds, fast preview.",
    estCredits: 0.35,
    estRuntimeSec: 22,
    defaults: { resolution: "768x432", steps: 0, guidance: 0, seed: "random" },
    examples: [
      {
        title: "City teaser",
        prompt:
          "slow pan across a futuristic city skyline at dusk, moody haze, subtle camera shake, cinematic look",
      },
    ],
    tips: ["Shorter duration = faster previews and lower cost."],
  },
];

// Fast lookup table (serializable)
export const STUDIO_PRESETS_BY_ID: Record<string, Preset> = Object.fromEntries(
  STUDIO_PRESETS.map((p) => [p.id, p])
);

export function getPresetIds(): string[] {
  return STUDIO_PRESETS.map((p) => p.id);
}

export function getPresetById(id: string): Preset | undefined {
  return STUDIO_PRESETS_BY_ID[id];
}

/** Utility for UI filtering on /studio/presets */
export function filterPresets(opts?: {
  category?: Category | "All";
  workload?: Workload | "All";
  query?: string;
}): Preset[] {
  const cat = opts?.category ?? "All";
  const wl = opts?.workload ?? "All";
  const q = (opts?.query ?? "").trim().toLowerCase();

  return STUDIO_PRESETS.filter((p) => {
    if (cat !== "All" && p.category !== cat) return false;
    if (wl !== "All" && p.workload !== wl) return false;
    if (q) {
      const hay =
        `${p.name} ${p.category} ${p.desc} ${p.examples.map((e) => e.title + " " + e.prompt).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
