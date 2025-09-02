export async function GET() {
  // In a real app, fetch from an external metrics service
  const data = {
    nodesOnline: 42,
    jobsToday: 256,
    avgLatencyMs: 512,
    cacheHitRate: 0.76,
  };
  return Response.json(data);
}
