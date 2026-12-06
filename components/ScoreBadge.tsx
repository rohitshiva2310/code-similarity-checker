import { pct, scoreClasses } from "@/lib/client";

export function ScoreBadge({ score, large = false }: { score: number; large?: boolean }) {
  return (
    <span
      className={`inline-block rounded-md font-medium tabular-nums ${scoreClasses(score)} ${
        large ? "px-3 py-1 text-base" : "w-14 px-2 py-0.5 text-center text-xs"
      }`}
    >
      {pct(score)}
    </span>
  );
}
