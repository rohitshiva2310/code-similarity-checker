/**
 * DELETE /api/submissions/:id → removes a submission, its fingerprints and its reports
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";

export const DELETE = withErrors(async (_req: Request, { params }: IdParams) => {
  const { id } = await params;
  const { count } = await db.submission.deleteMany({ where: { id } });
  if (count === 0) throw new ApiError(404, "Submission not found");
  return Response.json({ deleted: true });
});
