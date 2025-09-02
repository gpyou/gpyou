"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Wand2, Code2, Cpu, Coins } from "lucide-react";

const StudioPane = dynamic(() => import("./panes/StudioPane"));
const ApiPane = dynamic(() => import("./panes/ApiPane"));
const ProvidersPane = dynamic(() => import("./panes/ProvidersPane"));
const InvestorsPane = dynamic(() => import("./panes/InvestorsPane"));

const personaTabs = [
  { key: "studio", label: "Studio", icon: Wand2 },
  { key: "api", label: "API", icon: Code2 },
  { key: "providers", label: "Providers", icon: Cpu },
  { key: "investors", label: "Investors", icon: Coins },
] as const;

type PersonaKey = typeof personaTabs[number]["key"];

export default function PersonaTabs() {
  const [tab, setTab] = useState<PersonaKey>("studio");

  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
      <div className="flex items-center gap-2" role="tablist">
        {personaTabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm transition ${
              tab === key
                ? "bg-neutral-800 text-white"
                : "bg-neutral-900 text-neutral-400 hover:text-neutral-200"
            }`}
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-5">
        {tab === "studio" && (
          <div role="tabpanel" id="panel-studio" aria-labelledby="tab-studio">
            <StudioPane />
          </div>
        )}
        {tab === "api" && (
          <div role="tabpanel" id="panel-api" aria-labelledby="tab-api">
            <ApiPane />
          </div>
        )}
        {tab === "providers" && (
          <div role="tabpanel" id="panel-providers" aria-labelledby="tab-providers">
            <ProvidersPane />
          </div>
        )}
        {tab === "investors" && (
          <div role="tabpanel" id="panel-investors" aria-labelledby="tab-investors">
            <InvestorsPane />
          </div>
        )}
      </div>
    </div>
  );
}
