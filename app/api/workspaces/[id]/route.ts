/**
 * GET    /api/workspaces/:id  → workspace + submissions + similarity leaderboard
 * DELETE /api/workspaces/:id  → deletes it and everything inside (cascade)
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";

export const GET = withErrors(async (_req: Request, { params }: IdParams) => {
  const { id } = await params;
  const workspace = await db.workspace.findUnique({ where: { id } });
  if (!workspace) throw new ApiError(404, "Workspace not found");

  const [submissions, reports, reportCount] = await Promise.all([
    db.submission.findMany({
      where: { workspaceId: id },
      orderBy: { createdAt: "asc" },
      // rawContent is left out on purpose — it's only needed in the diff viewer
      select: {
        id: true, filename: true, language: true, tokenCount: true,
        fingerprintCount: true, isTemplate: true, createdAt: true,
      },
    }),
    db.matchReport.findMany({
      where: { workspaceId: id },
      orderBy: { maxScore: "desc" }, // served by the [workspaceId, maxScore DESC] index
      take: 500,
      select: {
        id: true, maxScore: true, scoreA: true, scoreB: true, jaccard: true, matchedCount: true,
        submissionA: { select: { id: true, filename: true } },
        submissionB: { select: { id: true, filename: true } },
      },
    }),
    db.matchReport.count({ where: { workspaceId: id } }), // total, even past the 500 shown
  ]);

  return Response.json({ workspace, submissions, reports, reportCount });
});

export const DELETE = withErrors(async (_req: Request, { params }: IdParams) => {
  const { id } = await params;
  const { count } = await db.workspace.deleteMany({ where: { id } });
  if (count === 0) throw new ApiError(404, "Workspace not found");
  return Response.json({ deleted: true });
});
