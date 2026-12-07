/**
 * POST /api/workspaces   body: { title, mode: "CODE" | "PROSE" }
 *
 * There is no list endpoint: workspaces are unauthenticated and accessed
 * only by their unguessable UUID.
 */
import { db } from "@/lib/db";
import { ApiError, withErrors } from "@/lib/api";
import { DEFAULT_PARAMS } from "@/lib/similarity";

export const POST = withErrors(async (req: Request) => {
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const mode = body?.mode ?? "CODE";

  if (!title) throw new ApiError(400, "title is required");
  if (title.length > 100) throw new ApiError(400, "title must be at most 100 characters");
  if (mode !== "CODE" && mode !== "PROSE") throw new ApiError(400, 'mode must be "CODE" or "PROSE"');

  const { k, w } = DEFAULT_PARAMS[mode as "CODE" | "PROSE"];
  const workspace = await db.workspace.create({
    data: { title, mode, kSize: k, windowSize: w },
  });
  return Response.json(workspace, { status: 201 });
});
