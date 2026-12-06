import Link from "next/link";
import { pct, type ReportRow } from "@/lib/client";
import { ScoreBadge } from "@/components/ScoreBadge";
import { card, muted } from "@/components/ui";

export function Leaderboard({ reports, submissionCount }: { reports: ReportRow[]; submissionCount: number }) {
  return (
    <section className={card}>
      <h2 className="text-sm font-medium">Most similar pairs</h2>
      {reports.length === 0 ? (
        <p className={`mt-3 text-sm ${muted}`}>
          {submissionCount < 2
            ? "Upload at least two submissions to compare them."
            : "No shared code or text found between any submissions."}
        </p>
      ) : (
        <ul className="mt-2">
          {reports.map((r) => (
            <li key={r.id} className="border-t border-black/5 first:border-t-0 dark:border-white/10">
              <Link
                href={`/r/${r.id}`}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-black/5 dark:hover:bg-white/5"
              >
                <ScoreBadge score={r.maxScore} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {r.submissionA.filename} <span className={muted}>↔</span> {r.submissionB.filename}
                  </span>
                  <span className={`block text-xs ${muted}`}>
                    {pct(r.scoreA)} of A found in B · {pct(r.scoreB)} of B found in A
                  </span>
                </span>
                <span className={muted} aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className={`mt-3 text-xs ${muted}`}>
        Red ≥ 70% · Amber 40–69% · Green &lt; 40%. Score = the higher of the two percentages. Click a pair to compare.
      </p>
    </section>
  );
}
