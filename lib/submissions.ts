/**
 * Adds one submission to a workspace:
 *  1. normalize and fingerprint the text
 *  2. store the submission and its fingerprints in one transaction
 *  3. find candidate submissions sharing at least one hash, using the
 *     (workspaceId, hash, submissionId) index, instead of comparing all pairs
 *  4. compare against each candidate and store a MatchReport per pair
 */
import { db } from "@/lib/db";
import { ApiError } from "@/lib/api";
import {
  compareFingerprints,
  detectLanguage,
  fingerprintDocument,
  type Fingerprint,
  type Language,
} from "@/lib/similarity";
import type { Workspace } from "@/generated/prisma/client";

export const MAX_FILE_CHARS = 200_000; // ~200 KB of text per submission
export const MAX_FILES_PER_UPLOAD = 50;

export interface AddSubmissionInput {
  filename: string;
  content: string;
  isTemplate: boolean;
}

export interface AddSubmissionResult {
  id: string;
  filename: string;
  language: Language;
  tokenCount: number;
  fingerprintCount: number;
  isTemplate: boolean;
  comparedWith: number; // how many earlier submissions it was compared to
  topMatch: { submissionId: string; filename: string; maxScore: number } | null;
}

/**
 * Strips the BOM and normalizes line endings. The result is both fingerprinted
 * and stored, so highlight offsets stay valid.
 */
export function cleanText(raw: string): string {
  return raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

export async function addSubmission(
  workspace: Workspace,
  input: AddSubmissionInput,
): Promise<AddSubmissionResult> {
  const filename = input.filename.trim().slice(0, 200) || "untitled.txt";
  const content = cleanText(input.content);

  if (content.trim().length === 0) throw new ApiError(400, `${filename}: file is empty`);
  if (content.length > MAX_FILE_CHARS)
    throw new ApiError(413, `${filename}: too large (max ${MAX_FILE_CHARS.toLocaleString()} characters)`);
  if (content.includes("\u0000"))
    throw new ApiError(415, `${filename}: looks like a binary file, not text/code`);

  // ── 1. fingerprint ──
  const language: Language = workspace.mode === "PROSE" ? "TEXT" : detectLanguage(filename);
  const { tokenCount, fingerprints } = fingerprintDocument(content, {
    mode: workspace.mode,
    language,
    k: workspace.kSize,
    w: workspace.windowSize,
  });

  // ── 2. store submission + fingerprints atomically ──
  const submission = await db.$transaction(
    async (tx) => {
      const s = await tx.submission.create({
        data: {
          workspaceId: workspace.id,
          filename,
          language,
          rawContent: content,
          tokenCount,
          fingerprintCount: fingerprints.length,
          isTemplate: input.isTemplate,
        },
      });
      if (fingerprints.length > 0) {
        await tx.fingerprint.createMany({
          data: fingerprints.map((fp) => ({
            workspaceId: workspace.id,
            submissionId: s.id,
            hash: fp.hash,
            startOffset: fp.startOffset,
            endOffset: fp.endOffset,
          })),
        });
      }
      return s;
    },
    { timeout: 30_000 }, // large inserts can exceed the 5 s default
  );

  const result: AddSubmissionResult = {
    id: submission.id,
    filename,
    language,
    tokenCount,
    fingerprintCount: fingerprints.length,
    isTemplate: input.isTemplate,
    comparedWith: 0,
    topMatch: null,
  };

  // Templates are not compared; their hashes are only used for exclusion.
  if (input.isTemplate || fingerprints.length === 0) return result;

  // ── 3. candidate search via the index ──
  const hashList = [...new Set(fingerprints.map((f) => f.hash.toString()))];
  const candidates = await db.$queryRaw<{ submissionId: string }[]>`
    SELECT DISTINCT f."submissionId"
    FROM "Fingerprint" f
    JOIN "Submission" s ON s."id" = f."submissionId"
    WHERE f."workspaceId" = ${workspace.id}
      AND f."hash" = ANY(${hashList}::bigint[])
      AND f."submissionId" <> ${submission.id}
      AND s."isTemplate" = false
  `;
  if (candidates.length === 0) return result;
  const candidateIds = candidates.map((c) => c.submissionId);

  // Hashes from templates are excluded from scoring.
  const templateRows = await db.fingerprint.findMany({
    where: { workspaceId: workspace.id, submission: { isTemplate: true } },
    select: { hash: true },
    distinct: ["hash"],
  });
  const templateHashes = new Set(templateRows.map((r) => r.hash));

  // Load all candidate fingerprints in one query and group by submission.
  const candidateFps = await db.fingerprint.findMany({
    where: { submissionId: { in: candidateIds } },
    select: { submissionId: true, hash: true, startOffset: true, endOffset: true },
  });
  const bySubmission = new Map<string, Fingerprint[]>();
  for (const { submissionId, ...fp } of candidateFps) {
    const list = bySubmission.get(submissionId);
    if (list) list.push(fp);
    else bySubmission.set(submissionId, [fp]);
  }

  // ── 4. compare + build reports ──
  const reports = [];
  for (const otherId of candidateIds) {
    const otherFps = bySubmission.get(otherId) ?? [];
    // Pairs are stored with the smaller id as submission A
    const newIsA = submission.id < otherId;
    const cmp = newIsA
      ? compareFingerprints(fingerprints, otherFps, templateHashes)
      : compareFingerprints(otherFps, fingerprints, templateHashes);
    if (cmp.matchedCount === 0) continue; // only template hashes were shared
    reports.push({
      workspaceId: workspace.id,
      submissionAId: newIsA ? submission.id : otherId,
      submissionBId: newIsA ? otherId : submission.id,
      jaccard: cmp.jaccard,
      scoreA: cmp.scoreA,
      scoreB: cmp.scoreB,
      maxScore: cmp.maxScore,
      matchedCount: cmp.matchedCount,
      matchedSpans: cmp.matchedSpans as unknown as object,
    });
  }
  if (reports.length > 0) {
    await db.matchReport.createMany({ data: reports, skipDuplicates: true });
  }
  result.comparedWith = reports.length;

  const best = reports.reduce<(typeof reports)[number] | null>(
    (top, r) => (!top || r.maxScore > top.maxScore ? r : top),
    null,
  );
  if (best) {
    const otherId = best.submissionAId === submission.id ? best.submissionBId : best.submissionAId;
    const other = await db.submission.findUnique({ where: { id: otherId }, select: { filename: true } });
    result.topMatch = { submissionId: otherId, filename: other?.filename ?? "?", maxScore: best.maxScore };
  }
  return result;
}
