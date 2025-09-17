// Dynamic epoch index for provider earnings UI.
// Returns a small list of recent weekly epoch IDs (uint64 as string).
// Epoch definition matches receipts/docs: floor(unix_secs / 604800).

export async function GET() {
  try {
    const now = Math.floor(Date.now() / 1000);
    const cur = Math.floor(now / 604800);
    const out: number[] = [];
    for (let i = 0; i < 12; i++) out.push(cur - i);
    return Response.json(out);
  } catch (e: any) {
    return Response.json({ error: e?.message || "failed" }, { status: 500 });
  }
}

