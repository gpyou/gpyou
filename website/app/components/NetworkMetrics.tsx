"use client";
import { useState, useEffect } from "react";
import Metric from "./ui/Metric";

type Metrics = {
  nodesOnline: number;
  jobsToday: number;
  avgLatencyMs: number;
  cacheHitRate: number;
};

export default function NetworkMetrics() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  useEffect(() => {
    fetch("/api/metrics")
      .then((res) => res.json())
      .then(setMetrics)
      .catch(() => {});
  }, []);

  return (
    <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
      <Metric label="Nodes online" value={metrics ? String(metrics.nodesOnline) : "—"} hint="Realtime soon; see /network" />
      <Metric label="Jobs today" value={metrics ? String(metrics.jobsToday) : "—"} hint="Studio + API" />
      <Metric label="Avg. job latency" value={metrics ? `${metrics.avgLatencyMs} ms` : "—"} hint="p50 across regions" />
      <Metric label="Cache hit rate" value={metrics ? `${Math.round(metrics.cacheHitRate * 100)}%` : "—"} hint="Model & asset caches" />
    </div>
  );
}
