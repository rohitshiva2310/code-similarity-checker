/**
 * GET /api/workspaces/:id/export → downloads every pair as a CSV file
 * (opens in Excel / Google Sheets), highest similarity first.
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";

/** Quote a CSV cell. Also defuses "formula injection": a filename like
 *  =HYPERLINK(...) would otherwise run as a formula in Excel. */
function cell(value: string | number): string {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const pct = (x: number) => Math.round(x * 1000) / 10; // 0.9234 → 92.3

export const GET = withErrors(async (req: Request, { params }: IdParams) => {
  const { id } = await params;
  const workspace = await db.workspace.findUnique({ where: { id }, select: { title: true } });
  if (!workspace) throw new ApiError(404, "Workspace not found");

  const reports = await db.matchReport.findMany({
    where: { workspaceId: id },
    orderBy: { maxScore: "desc" },
    select: {
      id: true, maxScore: true, scoreA: true, scoreB: true, jaccard: true,
      matchedCount: true, matchedSpans: true,
      submissionA: { select: { filename: true } },
      submissionB: { select: { filename: true } },
    },
  });

  const origin = new URL(req.url).origin; // e.g. https://code-similarity-checker.vercel.app
  const header = [
    "File A", "File B", "Similarity %", "% of A found in B", "% of B found in A",
    "Jaccard %", "Matched blocks", "Shared fingerprints", "Comparison link",
  ];
  const rows = reports.map((r) => [
    r.submissionA.filename,
    r.submissionB.filename,
    pct(r.maxScore),
    pct(r.scoreA),
    pct(r.scoreB),
    pct(r.jaccard),
    Array.isArray(r.matchedSpans) ? r.matchedSpans.length : 0,
    r.matchedCount,
    `${origin}/r/${r.id}`,
  ]);

  // "﻿" tells Excel the file is UTF-8 (so names like "José.py" look right)
  const csv = "﻿" + [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
  const safeTitle = workspace.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-") || "workspace";
  const asciiTitle = safeTitle.replace(/[^A-Za-z0-9_-]/g, "") || "workspace"; // for older browsers

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${asciiTitle}-similarity.csv"; filename*=UTF-8''${encodeURIComponent(safeTitle)}-similarity.csv`,
      "Cache-Control": "no-store",
    },
  });
});
