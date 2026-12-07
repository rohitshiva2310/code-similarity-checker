"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, forgetWorkspace, rememberWorkspace, type WorkspaceData } from "@/lib/client";
import { UploadPanel } from "@/components/UploadPanel";
import { SubmissionList } from "@/components/SubmissionList";
import { ResultsPanel } from "@/components/ResultsPanel";
import { btn, card, muted } from "@/components/ui";

export function WorkspaceView({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  // Fetch the workspace and put the result into state (used on open + after uploads/deletes)
  const apply = useCallback(
    (result: { data: WorkspaceData } | { error: Error & { status?: number } }) => {
      if ("data" in result) {
        setData(result.data);
        setError(null);
        const w = result.data.workspace;
        rememberWorkspace({ id: w.id, title: w.title, mode: w.mode, createdAt: w.createdAt });
      } else {
        const notFound = result.error.status === 404;
        if (notFound) forgetWorkspace(id);
        setError({ message: result.error.message, notFound });
      }
    },
    [id],
  );

  const fetchWorkspace = useCallback(
    () =>
      api<WorkspaceData>(`/api/workspaces/${id}`).then(
        (data) => ({ data }),
        (error) => ({ error }),
      ),
    [id],
  );

  const load = useCallback(() => fetchWorkspace().then(apply), [fetchWorkspace, apply]);

  useEffect(() => {
    let active = true; // ignore the answer if you've already left the page
    fetchWorkspace().then((r) => active && apply(r));
    return () => {
      active = false;
    };
  }, [fetchWorkspace, apply]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt("Copy this link:", window.location.href);
    }
  }

  async function deleteWorkspace() {
    if (!data) return;
    if (!confirm(`Delete "${data.workspace.title}" and all its submissions? This can't be undone.`)) return;
    try {
      await api(`/api/workspaces/${id}`, { method: "DELETE" });
      forgetWorkspace(id);
      router.push("/");
    } catch (err) {
      alert((err as Error).message);
    }
  }

  if (error) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-12">
        <div className={card}>
          <h1 className="font-medium">{error.notFound ? "Workspace not found" : "Couldn't load this workspace"}</h1>
          <p className={`mt-1 text-sm ${muted}`}>
            {error.notFound ? "It may have been deleted, or the link is incomplete." : error.message}
          </p>
          <Link href="/" className={`${btn} mt-4`}>← All workspaces</Link>
        </div>
      </main>
    );
  }

  if (!data) {
    return <main className={`mx-auto w-full max-w-6xl px-4 py-12 text-sm ${muted}`}>Loading…</main>;
  }

  const { workspace, submissions, reports, reportCount } = data;
  const templateCount = submissions.filter((s) => s.isTemplate).length;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <Link href="/" className={`text-sm ${muted} hover:underline`}>← Similarity Checker</Link>

      <header className="mt-2 mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{workspace.title}</h1>
        <span className="rounded bg-black/5 px-2 py-0.5 text-xs dark:bg-white/10">
          {workspace.mode === "CODE" ? "Code" : "Prose"}
        </span>
        <span className={`text-xs ${muted}`}>
          {submissions.length - templateCount} submissions{templateCount > 0 && ` · ${templateCount} starter`}
        </span>
        <div className="ml-auto flex gap-2">
          <button className={btn} onClick={copyLink}>{copied ? "Copied ✓" : "Copy link"}</button>
          <button className={`${btn} hover:text-red-700 dark:hover:text-red-300`} onClick={deleteWorkspace}>
            Delete workspace
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="flex flex-col gap-4">
          <UploadPanel
            workspaceId={workspace.id}
            mode={workspace.mode}
            hasSubmissions={submissions.length > 0}
            onUploaded={load}
          />
          <SubmissionList submissions={submissions} onDeleted={load} />
        </div>
        <div>
          <ResultsPanel
            workspaceId={workspace.id}
            reports={reports}
            reportCount={reportCount}
            submissionCount={submissions.length - templateCount}
          />
        </div>
      </div>
    </main>
  );
}
