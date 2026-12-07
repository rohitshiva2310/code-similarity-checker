"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, pct, type ReportDetail } from "@/lib/client";
import { DiffPane, blockColor, type Range } from "@/components/DiffPane";
import { ScoreBadge } from "@/components/ScoreBadge";
import { btn, card, muted } from "@/components/ui";

/** Offset → line number (1-based), using a precomputed list of line starts. */
function lineFinder(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** Scroll a pane (not the whole page) so the block sits near the top third, then flash it. */
function scrollToBlock(pane: HTMLDivElement | null, side: "a" | "b", block: number) {
  const el = document.getElementById(`${side}-block-${block}`);
  if (!pane || !el) return;
  const paneBox = pane.getBoundingClientRect();
  const elBox = el.getBoundingClientRect();
  pane.scrollTo({
    top: pane.scrollTop + (elBox.top - paneBox.top) - pane.clientHeight / 3,
    behavior: "smooth",
  });
  // flash every piece of this block (a block can span several lines)
  pane.querySelectorAll(`mark[data-block="${block}"]`).forEach((m) => {
    m.classList.remove("flash");
    void (m as HTMLElement).offsetWidth; // restart the animation
    m.classList.add("flash");
  });
}

export function ReportView({ id }: { id: string }) {
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [error, setError] = useState("");
  const paneA = useRef<HTMLDivElement>(null);
  const paneB = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<ReportDetail>(`/api/reports/${id}`)
      .then(setReport)
      .catch((err: Error & { status?: number }) =>
        setError(err.status === 404 ? "This report no longer exists. One of its files may have been deleted." : err.message),
      );
  }, [id]);

  // Blocks in reading order of file A, numbered 0, 1, 2 …
  const view = useMemo(() => {
    if (!report) return null;
    const spans = [...report.matchedSpans].sort((x, y) => x.aStart - y.aStart || x.bStart - y.bStart);
    const lineA = lineFinder(report.submissionA.rawContent);
    const lineB = lineFinder(report.submissionB.rawContent);
    return {
      rangesA: spans.map<Range>((s, i) => ({ start: s.aStart, end: s.aEnd, block: i })),
      rangesB: spans.map<Range>((s, i) => ({ start: s.bStart, end: s.bEnd, block: i })),
      chips: spans.map((s, i) => ({
        block: i,
        a: [lineA(s.aStart), lineA(Math.max(s.aStart, s.aEnd - 1))],
        b: [lineB(s.bStart), lineB(Math.max(s.bStart, s.bEnd - 1))],
      })),
    };
  }, [report]);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-12">
        <div className={card}>
          <h1 className="font-medium">Couldn&apos;t open this comparison</h1>
          <p className={`mt-1 text-sm ${muted}`}>{error}</p>
          <Link href="/" className={`${btn} mt-4`}>← All workspaces</Link>
        </div>
      </main>
    );
  }
  if (!report || !view) {
    return <main className={`mx-auto w-full max-w-7xl px-4 py-12 text-sm ${muted}`}>Loading…</main>;
  }

  const wrap = report.workspace.mode === "PROSE";

  // "Download PDF" = the browser's own print dialog → "Save as PDF".
  // The page title becomes the suggested file name.
  function downloadPdf() {
    const previous = document.title;
    document.title = `${report!.submissionA.filename} vs ${report!.submissionB.filename} - similarity report`;
    window.addEventListener("afterprint", () => (document.title = previous), { once: true });
    window.print();
  }
  const range = (r: number[]) => (r[0] === r[1] ? `line ${r[0]}` : `lines ${r[0]}–${r[1]}`);

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8">
      <div className="flex items-center gap-3 print:hidden">
        <Link href={`/w/${report.workspace.id}`} className={`text-sm ${muted} hover:underline`}>
          ← {report.workspace.title}
        </Link>
        <button className={`${btn} ml-auto`} onClick={downloadPdf}>
          Download PDF
        </button>
      </div>

      {/* only visible on the printed / PDF page */}
      <p className="mb-2 hidden text-xs text-neutral-500 print:block">
        Similarity Checker report · {report.workspace.title} · {new Date().toLocaleString()} ·{" "}
        {typeof window !== "undefined" ? window.location.href : ""}
      </p>

      <header className="mt-2 mb-4 flex flex-wrap items-center gap-3">
        <ScoreBadge score={report.maxScore} large />
        <h1 className="text-lg font-semibold tracking-tight">
          {report.submissionA.filename} <span className={muted}>↔</span> {report.submissionB.filename}
        </h1>
        <span className={`text-sm ${muted}`}>
          {pct(report.scoreA)} of A found in B · {pct(report.scoreB)} of B found in A · Jaccard{" "}
          {pct(report.jaccard)} · {view.chips.length} matched block{view.chips.length === 1 ? "" : "s"}
        </span>
      </header>

      {view.chips.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {view.chips.map((c) => (
            <button
              key={c.block}
              onClick={() => {
                scrollToBlock(paneA.current, "a", c.block);
                scrollToBlock(paneB.current, "b", c.block);
              }}
              className={`rounded-md px-2.5 py-1 text-xs text-neutral-900 dark:text-neutral-100 ${blockColor(c.block)}`}
            >
              {wrap ? `Block ${c.block + 1}` : `A ${range(c.a)} ↔ B ${range(c.b)}`}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-1">
        <DiffPane
          ref={paneA}
          side="a"
          filename={report.submissionA.filename}
          text={report.submissionA.rawContent}
          ranges={view.rangesA}
          wrap={wrap}
          onBlockClick={(b) => scrollToBlock(paneB.current, "b", b)}
        />
        <DiffPane
          ref={paneB}
          side="b"
          filename={report.submissionB.filename}
          text={report.submissionB.rawContent}
          ranges={view.rangesB}
          wrap={wrap}
          onBlockClick={(b) => scrollToBlock(paneA.current, "a", b)}
        />
      </div>
      <p className={`mt-3 text-xs ${muted} print:hidden`}>
        Each color is one matching block. Click a highlighted block to jump to its match on the other side.
      </p>
    </main>
  );
}
