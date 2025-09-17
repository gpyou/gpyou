import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

function artifactsDir() {
  // Repo root is one up from website cwd
  return path.join(process.cwd(), "..", "gateway", "crates", "epoch-aggregator", "artifacts");
}

export async function GET() {
  try {
    const dir = artifactsDir();
    const entries = await fs.readdir(dir).catch(() => [] as string[]);
    const re = /^(epoch|merkle|root)-(\d+)\.(json|txt)$/;
    const byEpoch = new Map<number, Set<string>>();
    for (const name of entries) {
      const m = name.match(re);
      if (!m) continue;
      const ep = Number(m[2]);
      if (!byEpoch.has(ep)) byEpoch.set(ep, new Set());
      byEpoch.get(ep)!.add(name);
    }
    const epochs = Array.from(byEpoch.keys()).sort((a,b)=>a-b);
    if (epochs.length === 0) {
      return NextResponse.json({ error: "no artifacts found" }, { status: 404 });
    }
    const latest = epochs[epochs.length - 1]!;
    const files = byEpoch.get(latest)!;
    const rootFile = Array.from(files).find(f=>f.startsWith("root-")) || null;
    let root = "";
    if (rootFile) {
      try { root = (await fs.readFile(path.join(dir, rootFile), "utf8")).trim(); } catch {}
    }
    return NextResponse.json({
      epoch: latest,
      root,
      files: {
        epochJson: `epoch-${latest}.json`,
        merkleJson: `merkle-${latest}.json`,
        rootTxt: `root-${latest}.txt`,
      },
      download: {
        epochJson: `/api/admin/aggregator/file?name=epoch-${latest}.json`,
        merkleJson: `/api/admin/aggregator/file?name=merkle-${latest}.json`,
        rootTxt: `/api/admin/aggregator/file?name=root-${latest}.txt`,
      }
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

