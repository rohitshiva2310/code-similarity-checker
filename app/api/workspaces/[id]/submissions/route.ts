/**
 * POST /api/workspaces/:id/submissions      (multipart/form-data)
 *
 *   files       one or more files   (repeat the field for several files)
 *   pasteText   optional pasted code/text
 *   pasteName   optional name for the pasted text, e.g. "alice.py"
 *               (the extension decides the language in CODE workspaces)
 *   isTemplate  "true" → treat everything in this upload as starter code
 *
 * Files are processed one after another, so files in the SAME upload are
 * compared with each other too. A bad file doesn't stop the others.
 */
import { db } from "@/lib/db";
import { ApiError, withErrors, type IdParams } from "@/lib/api";
import { addSubmission, MAX_FILES_PER_UPLOAD, type AddSubmissionResult } from "@/lib/submissions";

export const maxDuration = 60; // seconds — Vercel's limit for this function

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

  // 201 if anything was saved, 400 if every single file failed
  return Response.json({ created, failed }, { status: created.length > 0 ? 201 : 400 });
});
