/**
 * GET /api/workspaces/:id/pairs  all pairs in a compact form for the heatmap
 *   { submissions: [{ id, filename }], pairs: [{ id, a, b, score }] }
 * Templates are excluded.
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";

export const GET = withErrors(async (_req: Request, { params }: IdParams) => {
  const { id } = await params;
  const workspace = await db.workspace.findUnique({ where: { id }, select: { id: true } });
  if (!workspace) throw new ApiError(404, "Workspace not found");

  const [submissions, reports] = await Promise.all([
    db.submission.findMany({
      where: { workspaceId: id, isTemplate: false },
      orderBy: { filename: "asc" },
      select: { id: true, filename: true },
    }),
    db.matchReport.findMany({
      where: { workspaceId: id },
      select: { id: true, submissionAId: true, submissionBId: true, maxScore: true },
    }),
  ]);

  return Response.json({
    submissions,
    pairs: reports.map((r) => ({ id: r.id, a: r.submissionAId, b: r.submissionBId, score: r.maxScore })),
  });
});
