/**
 * GET /api/reports/:id  scores, both files' contents and matched ranges
 * matchedSpans: [{ aStart, aEnd, bStart, bEnd }] as offsets into rawContent
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";

const fileFields = { id: true, filename: true, language: true, rawContent: true } as const;

export const GET = withErrors(async (_req: Request, { params }: IdParams) => {
  const { id } = await params;
  const report = await db.matchReport.findUnique({
    where: { id },
    include: {
      workspace: { select: { id: true, title: true, mode: true } },
      submissionA: { select: fileFields },
      submissionB: { select: fileFields },
    },
  });
  if (!report) throw new ApiError(404, "Report not found");
  return Response.json(report);
});
