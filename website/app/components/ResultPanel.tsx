"use client";

import { useMemo, useState } from "react";
import type { JsonResult } from "@/lib/http";

export default function ResultPanel({ title = "Result", result }: { title?: string; result: JsonResult | null }) {
  const [expanded, setExpanded] = useState(false);
  const body = useMemo(() => {
    if (!result) return "";
    const payload = result.ok ? (result.data ?? result.rawText ?? "") : (result.error ?? result.data ?? result.rawText ?? "");
    try {
      const j = typeof payload === "string" ? JSON.parse(payload) : payload;
      return JSON.stringify(j, null, 2);
    } catch {
      return String(payload ?? "");
    }
  }, [result]);

  const lines = useMemo(() => body.split(/\r?\n/), [body]);
  const short = lines.slice(0, 12).join("\n");
  const hasMore = lines.length > 12;

  if (!result) return null;

  const badge = result.ok ? "text-emerald-300" : result.status === 404 ? "text-amber-300" : "text-red-300";

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium text-neutral-200">{title}</div>
        <div className="text-xs text-neutral-400">
          <span className={badge}>HTTP {result.status}</span>
          <span className="mx-2">•</span>
          <span>{result.durationMs} ms</span>
        </div>
      </div>
      <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-neutral-800 bg-black/40 p-2 text-xs text-neutral-300">
        {expanded ? body : short}
      </pre>
      {hasMore && (
        <div className="mt-2 text-right">
          <button onClick={() => setExpanded((v) => !v)} className="text-xs text-neutral-300 hover:text-neutral-100">
            {expanded ? "Show less" : "Show more"}
          </button>
        </div>
      )}
    </div>
  );
}

