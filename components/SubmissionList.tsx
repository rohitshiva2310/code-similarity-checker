"use client";

import { useState } from "react";
import { api, type SubmissionInfo } from "@/lib/client";
import { card, muted } from "@/components/ui";

const LANGUAGE_LABEL: Record<string, string> = {
  C: "C", CPP: "C++", JAVA: "Java", PYTHON: "Python", JAVASCRIPT: "JS/TS", TEXT: "Text",
};

export function SubmissionList({
  submissions,
  onDeleted,
}: {
  submissions: SubmissionInfo[];
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function remove(s: SubmissionInfo) {
    if (!confirm(`Delete ${s.filename}? Its similarity results will be removed too.`)) return;
    setDeleting(s.id);
    setError("");
    try {
      await api(`/api/submissions/${s.id}`, { method: "DELETE" });
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  return (
    <section className={card}>
      <h2 className="text-sm font-medium">
        Submissions <span className={`font-normal ${muted}`}>({submissions.length})</span>
      </h2>
      {submissions.length === 0 ? (
        <p className={`mt-3 text-sm ${muted}`}>Nothing uploaded yet.</p>
      ) : (
        <ul className="mt-2 max-h-80 overflow-y-auto">
          {submissions.map((s) => (
            <li
              key={s.id}
              className="flex items-center gap-2 border-t border-black/5 py-2 text-sm first:border-t-0 dark:border-white/10"
            >
              <span className="min-w-0 flex-1 truncate" title={s.filename}>{s.filename}</span>
              {s.isTemplate && (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                  starter
                </span>
              )}
              <span className={`w-12 text-right text-xs ${muted}`}>{LANGUAGE_LABEL[s.language] ?? s.language}</span>
              <button
                onClick={() => remove(s)}
                disabled={deleting === s.id}
                className={`rounded px-1.5 py-0.5 text-xs ${muted} hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:hover:bg-red-950 dark:hover:text-red-300`}
                aria-label={`Delete ${s.filename}`}
              >
                {deleting === s.id ? "…" : "Delete"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
