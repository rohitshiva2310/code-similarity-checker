"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, pct } from "@/lib/client";
import { muted } from "@/components/ui";

interface PairsData {
  submissions: { id: string; filename: string }[];
  pairs: { id: string; a: string; b: string; score: number }[];
}

/** Heatmap color buckets (same red / amber / green thresholds as the list). */
const BUCKETS: { min: number; cls: string; label: string }[] = [
  { min: 0.85, cls: "bg-red-600 text-white", label: "85–100%" },
  { min: 0.7, cls: "bg-red-400 text-white dark:bg-red-500", label: "70–84%" },
  { min: 0.55, cls: "bg-amber-400 text-amber-950", label: "55–69%" },
  { min: 0.4, cls: "bg-amber-200 text-amber-950 dark:bg-amber-300", label: "40–54%" },
  { min: 0.2, cls: "bg-green-300 text-green-950 dark:bg-green-700 dark:text-green-50", label: "20–39%" },
  { min: 0, cls: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200", label: "1–19%" },
];
const NO_MATCH = "bg-neutral-100 dark:bg-neutral-800";
const bucket = (score: number) => BUCKETS.find((b) => score >= b.min)!.cls;

/**
 * "Group similar" order: start from the file with the strongest match, keep
 * adding whichever remaining file is most similar to ANY file already in the
 * current group; when nothing similar is left, start a new group. Files that
 * copied from each other end up next to each other → red squares on the diagonal.
 */
function groupSimilar(ids: string[], score: (x: string, y: string) => number): string[] {
  const best = new Map(ids.map((x) => [x, Math.max(0, ...ids.map((y) => (x === y ? 0 : score(x, y))))]));
  const remaining = new Set(ids);
  const order: string[] = [];
  while (remaining.size > 0) {
    // seed of a new group: the remaining file with the highest single match
    let seed = [...remaining][0];
    for (const x of remaining) if (best.get(x)! > best.get(seed)!) seed = x;
    const group = [seed];
    remaining.delete(seed);
    for (;;) {
      let next: string | null = null;
      let nextScore = 0;
      for (const x of remaining) {
        const s = Math.max(...group.map((g) => score(g, x)));
        if (s > nextScore) {
          next = x;
          nextScore = s;
        }
      }
      if (!next) break;
      group.push(next);
      remaining.delete(next);
    }
    order.push(...group);
  }
  return order;
}

export function SimilarityMatrix({ workspaceId, version }: { workspaceId: string; version: string }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ version: string; data?: PairsData; error?: string } | null>(null);
  const [sort, setSort] = useState<"group" | "name">("group");
  const [hover, setHover] = useState<string | null>(null);

  // (Re)load whenever the workspace changes (upload / delete → new `version`)
  useEffect(() => {
    let active = true;
    api<PairsData>(`/api/workspaces/${workspaceId}/pairs`).then(
      (data) => active && setLoaded({ version, data }),
      (err: Error) => active && setLoaded({ version, error: err.message }),
    );
    return () => {
      active = false;
    };
  }, [workspaceId, version]);

  const view = useMemo(() => {
    const data = loaded?.data;
    if (!data) return null;
    const names = new Map(data.submissions.map((s) => [s.id, s.filename]));
    const cell = new Map<string, { id: string; score: number }>();
    for (const p of data.pairs) {
      cell.set(`${p.a}|${p.b}`, { id: p.id, score: p.score });
      cell.set(`${p.b}|${p.a}`, { id: p.id, score: p.score });
    }
    const get = (x: string, y: string) => cell.get(`${x}|${y}`);
    const ids = data.submissions.map((s) => s.id); // already A–Z from the API
    const order = sort === "group" ? groupSimilar(ids, (x, y) => get(x, y)?.score ?? 0) : ids;
    return { names, get, order };
  }, [loaded, sort]);

  if (!loaded || loaded.version !== version) return <p className={`mt-3 text-sm ${muted}`}>Loading matrix…</p>;
  if (loaded.error) return <p className="mt-3 text-sm text-red-600 dark:text-red-400">{loaded.error}</p>;
  if (!view || view.order.length < 2)
    return <p className={`mt-3 text-sm ${muted}`}>Upload at least two submissions to see the matrix.</p>;

  const n = view.order.length;
  const size = Math.max(12, Math.min(36, Math.floor(400 / n))); // cell size in px, so ~all fits in the card
  const showNumbers = size >= 30;
  const [hx, hy] = hover ? hover.split("|") : [null, null];
  const hovered = hx && hy ? view.get(hx, hy) : undefined;

  return (
    <div className="mt-3">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className={muted}>Order:</span>
        {(["group", "name"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSort(s)}
            className={`rounded-md px-2 py-1 ${
              sort === s ? "bg-black/10 font-medium dark:bg-white/15" : `${muted} hover:bg-black/5 dark:hover:bg-white/5`
            }`}
          >
            {s === "group" ? "Group similar" : "A–Z"}
          </button>
        ))}
      </div>

      <div className="overflow-auto pb-1">
        <div
          className="grid w-max gap-px"
          style={{ gridTemplateColumns: `minmax(0, 9rem) repeat(${n}, ${size}px)` }}
          onMouseLeave={() => setHover(null)}
        >
          {/* top row: column numbers */}
          <div />
          {view.order.map((id, j) => (
            <div key={id} className={`text-center text-[10px] leading-5 ${muted}`} style={{ width: size }}>
              {size >= 18 ? j + 1 : ""}
            </div>
          ))}

          {view.order.map((rowId, i) => (
            <div key={rowId} className="contents">
              <div
                className={`truncate pr-2 text-right text-xs ${hx === rowId || hy === rowId ? "font-medium" : muted}`}
                style={{ lineHeight: `${size}px` }}
                title={view.names.get(rowId)}
              >
                <span className="mr-1 text-[10px] opacity-60">{i + 1}</span>
                {view.names.get(rowId)}
              </div>
              {view.order.map((colId) => {
                if (rowId === colId)
                  return <div key={colId} className="bg-neutral-300 dark:bg-neutral-600" style={{ height: size }} />;
                const c = view.get(rowId, colId);
                const label = `${view.names.get(rowId)} ↔ ${view.names.get(colId)}: ${c ? pct(c.score) : "no match"}`;
                return (
                  <button
                    key={colId}
                    disabled={!c}
                    title={label}
                    aria-label={label}
                    onMouseEnter={() => setHover(`${rowId}|${colId}`)}
                    onFocus={() => setHover(`${rowId}|${colId}`)}
                    onClick={() => c && router.push(`/r/${c.id}`)}
                    className={`flex items-center justify-center text-[10px] tabular-nums ${
                      c ? `${bucket(c.score)} cursor-pointer hover:ring-2 hover:ring-blue-500` : NO_MATCH
                    } ${hx === rowId || hy === colId ? "opacity-100" : hover ? "opacity-70" : ""}`}
                    style={{ height: size }}
                  >
                    {showNumbers && c ? Math.round(c.score * 100) : ""}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <p className="mt-2 h-5 truncate text-sm">
        {hx && hy ? (
          <>
            {view.names.get(hx)} <span className={muted}>↔</span> {view.names.get(hy)}:{" "}
            <span className="font-medium">{hovered ? pct(hovered.score) : "no shared code"}</span>
            {hovered && <span className={muted}> · click to compare</span>}
          </>
        ) : (
          <span className={muted}>Hover a square to see the pair. Click it to compare.</span>
        )}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {BUCKETS.map((b) => (
          <span key={b.label} className="flex items-center gap-1">
            <span className={`inline-block h-3 w-3 rounded-sm ${b.cls}`} />
            <span className={muted}>{b.label}</span>
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className={`inline-block h-3 w-3 rounded-sm ${NO_MATCH}`} />
          <span className={muted}>no match</span>
        </span>
      </div>
    </div>
  );
}
