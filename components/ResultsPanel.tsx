"use client";

import { useState } from "react";
import type { ReportRow } from "@/lib/client";
import { Leaderboard } from "@/components/Leaderboard";
import { SimilarityMatrix } from "@/components/SimilarityMatrix";
import { btn, card } from "@/components/ui";

/** Right-hand card on the workspace page: "Pairs list | Matrix" + CSV download. */
export function ResultsPanel({
  workspaceId,
  reports,
  reportCount,
  submissionCount,
}: {
  workspaceId: string;
  reports: ReportRow[];
  reportCount: number;
  submissionCount: number;
}) {
  const [tab, setTab] = useState<"list" | "matrix">("list");

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-medium">Most similar pairs</h2>
        <div role="tablist" aria-label="Results view" className="flex rounded-lg bg-black/5 p-0.5 text-xs dark:bg-white/10">
          {(["list", "matrix"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1 ${
                tab === t ? "bg-white font-medium shadow-sm dark:bg-neutral-700" : "text-neutral-600 dark:text-neutral-300"
              }`}
            >
              {t === "list" ? "Pairs list" : "Matrix"}
            </button>
          ))}
        </div>
        {reportCount > 0 && (
          // A normal link: the server answers with a file, so the browser downloads it
          <a href={`/api/workspaces/${workspaceId}/export`} className={`${btn} text-xs`} download>
            Download CSV
          </a>
        )}
      </div>

      {tab === "list" ? (
        <Leaderboard reports={reports} reportCount={reportCount} submissionCount={submissionCount} />
      ) : (
        <SimilarityMatrix workspaceId={workspaceId} version={`${submissionCount}:${reportCount}`} />
      )}
    </section>
  );
}
