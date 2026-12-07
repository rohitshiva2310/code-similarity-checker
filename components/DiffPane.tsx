"use client";

import { forwardRef, useMemo } from "react";

/** One color per matched block. Full class names so Tailwind can detect them. */
export const BLOCK_COLORS = [
  "bg-rose-200 dark:bg-rose-900/70",
  "bg-amber-200 dark:bg-amber-800/70",
  "bg-sky-200 dark:bg-sky-900/70",
  "bg-violet-200 dark:bg-violet-900/70",
  "bg-emerald-200 dark:bg-emerald-900/70",
  "bg-pink-200 dark:bg-pink-900/70",
  "bg-lime-200 dark:bg-lime-900/70",
  "bg-orange-200 dark:bg-orange-900/70",
];
export const blockColor = (i: number) => BLOCK_COLORS[i % BLOCK_COLORS.length];

export interface Range {
  start: number;
  end: number;
  block: number; // index of the matched block (same number on both sides)
}

interface Segment {
  text: string;
  block: number | null;
  first: boolean; // first segment of its block; carries the scroll-target id
}

/**
 * Splits the text into plain and highlighted segments. Where blocks overlap,
 * the lower-numbered block determines the color.
 */
function buildSegments(text: string, ranges: Range[]): Segment[] {
  const cuts = new Set<number>([0, text.length]);
  for (const r of ranges) {
    cuts.add(Math.max(0, Math.min(text.length, r.start)));
    cuts.add(Math.max(0, Math.min(text.length, r.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const seen = new Set<number>();
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const s = points[i];
    const e = points[i + 1];
    if (s === e) continue;
    let block: number | null = null;
    for (const r of ranges) {
      if (r.start <= s && r.end >= e && (block === null || r.block < block)) block = r.block;
    }
    const first = block !== null && !seen.has(block);
    if (block !== null) seen.add(block);
    segments.push({ text: text.slice(s, e), block, first });
  }
  return segments;
}

export const DiffPane = forwardRef<
  HTMLDivElement,
  {
    side: "a" | "b";
    filename: string;
    text: string;
    ranges: Range[];
    wrap: boolean; // wrap lines (prose) instead of showing line numbers (code)
    onBlockClick: (block: number) => void;
  }
>(function DiffPane({ side, filename, text, ranges, wrap, onBlockClick }, ref) {
  const segments = useMemo(() => buildSegments(text, ranges), [text, ranges]);
  const lineCount = useMemo(() => text.split("\n").length, [text]);

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border print:break-inside-auto print:overflow-visible border-black/10 bg-white dark:border-white/10 dark:bg-neutral-900">
      <div className="border-b border-black/10 px-4 py-2 text-sm font-medium dark:border-white/10">
        <span className="mr-2 rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10">{side.toUpperCase()}</span>
        {filename}
      </div>
      <div ref={ref} className="relative max-h-[70vh] overflow-auto print:max-h-none print:overflow-visible">
        <div className="flex font-mono text-xs leading-5">
          {!wrap && (
            <pre
              aria-hidden="true"
              className="sticky left-0 select-none border-r print:hidden border-black/5 bg-neutral-50 px-2 py-3 text-right text-neutral-400 dark:border-white/10 dark:bg-neutral-950 dark:text-neutral-600"
            >
              {Array.from({ length: lineCount }, (_, i) => i + 1).join("\n")}
            </pre>
          )}
          {/* wrap long lines when printing */}
          <pre className={`flex-1 px-3 py-3 ${wrap ? "whitespace-pre-wrap break-words" : "print:whitespace-pre-wrap print:break-all"}`}>
            {segments.map((seg, i) =>
              seg.block === null ? (
                <span key={i}>{seg.text}</span>
              ) : (
                <mark
                  key={i}
                  id={seg.first ? `${side}-block-${seg.block}` : undefined}
                  data-block={seg.block}
                  onClick={() => onBlockClick(seg.block!)}
                  title={`Block ${seg.block + 1}: click to jump to the match`}
                  className={`cursor-pointer rounded-sm text-inherit ${blockColor(seg.block)}`}
                >
                  {seg.text}
                </mark>
              ),
            )}
          </pre>
        </div>
      </div>
    </div>
  );
});
