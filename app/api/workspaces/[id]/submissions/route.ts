/**
 * POST /api/workspaces/:id/submissions      (multipart/form-data)
 *
 *   files       one or more files (repeated field)
 *   pasteText   optional pasted text
 *   pasteName   optional name for the pasted text; its extension sets the language
 *   isTemplate  "true" marks the whole upload as starter code
 *
 * Files are processed sequentially so files in the same upload are compared
 * with each other. Per-file failures are reported without aborting the batch.
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";
import { addSubmission, MAX_FILES_PER_UPLOAD, type AddSubmissionResult } from "@/lib/submissions";

export const maxDuration = 60; // seconds

export const POST = withErrors(async (req: Request, { params }: IdParams) => {
  const { id } = await params;
  const workspace = await db.workspace.findUnique({ where: { id } });
  if (!workspace) throw new ApiError(404, "Workspace not found");

  const form = await req.formData().catch(() => {
    throw new ApiError(400, "Send the upload as multipart/form-data");
  });

  const isTemplate = form.get("isTemplate") === "true";
  const inputs: { filename: string; read: () => Promise<string> }[] = [];

  for (const entry of form.getAll("files")) {
    if (typeof entry === "string") continue;
    inputs.push({ filename: entry.name || "untitled.txt", read: () => entry.text() });
  }
  const pasteText = form.get("pasteText");
  if (typeof pasteText === "string" && pasteText.trim()) {
    const pasteName = form.get("pasteName");
    const name = typeof pasteName === "string" && pasteName.trim() ? pasteName.trim() : "pasted.txt";
    inputs.push({ filename: name, read: async () => pasteText });
  }

  if (inputs.length === 0) throw new ApiError(400, "Add at least one file or some pasted text");
  if (inputs.length > MAX_FILES_PER_UPLOAD)
    throw new ApiError(400, `At most ${MAX_FILES_PER_UPLOAD} files per upload`);

  const created: AddSubmissionResult[] = [];
  const failed: { filename: string; error: string }[] = [];

  for (const input of inputs) {
    try {
      const content = await input.read();
      created.push(await addSubmission(workspace, { filename: input.filename, content, isTemplate }));
    } catch (err) {
      if (!(err instanceof ApiError)) console.error("[upload]", input.filename, err);
      failed.push({
        filename: input.filename,
        error: err instanceof ApiError ? err.message : "Could not process this file",
      });
    }
  }

  // 201 if at least one file was saved, otherwise 400
  return Response.json({ created, failed }, { status: created.length > 0 ? 201 : 400 });
});
