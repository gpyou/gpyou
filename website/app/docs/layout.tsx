// app/docs/layout.tsx
import type { ReactNode } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <Breadcrumbs
        baseHref="/docs"
        baseLabel="Docs"
        overrides={{
          onchain: "On-chain",
          "gpy-token": "GPY Token",
          providers: "Providers",
          quickstart: "Quickstart",
          overview: "Overview",
        }}
      />
      {children}
    </main>
  );
}
