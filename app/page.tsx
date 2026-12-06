"use client"; // this page uses state, clicks and localStorage → it runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, rememberWorkspace, timeAgo, useRecentWorkspaces, type Mode, type WorkspaceInfo } from "@/lib/client";
import { btnPrimary, card, input, muted } from "@/components/ui";

export default function HomePage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<Mode>("CODE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recent = useRecentWorkspaces(); // saved in this browser's localStorage

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Enter a workspace name");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const ws = await api<WorkspaceInfo>("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, mode }),
      });
      rememberWorkspace({ id: ws.id, title: ws.title, mode: ws.mode, createdAt: ws.createdAt });
      router.push(`/w/${ws.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12">
      <div className={card}>
        <h1 className="text-2xl font-semibold tracking-tight">Similarity Checker</h1>
        <p className={`mt-1 text-sm ${muted}`}>
          Find copied code and text using winnowing fingerprints.
        </p>

        <form onSubmit={createWorkspace} className="mt-5 flex flex-col gap-2 sm:flex-row">
          <input
            className={input}
            placeholder="CS101 Homework 3"
            value={title}
            maxLength={100}
            onChange={(e) => {
              setTitle(e.target.value);
              setError("");
            }}
            aria-label="Workspace name"
          />
          <select
            className={`${input} sm:w-32`}
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
            aria-label="Workspace type"
          >
            <option value="CODE">Code</option>
            <option value="PROSE">Prose</option>
          </select>
          <button className={`${btnPrimary} whitespace-nowrap`} disabled={busy}>
            {busy ? "Creating…" : "Create workspace"}
          </button>
        </form>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <p className={`mt-3 text-xs ${muted}`}>
          Code: C, C++, Java, Python, JavaScript (renamed variables still match). Prose: essays and
          reports (case, spacing and punctuation are ignored).
        </p>
      </div>

      <div className={`${card} mt-4`}>
        <h2 className="text-sm font-medium">
          Your workspaces <span className={`font-normal ${muted}`}>(saved in this browser)</span>
        </h2>
        {recent.length === 0 ? (
          <p className={`mt-3 text-sm ${muted}`}>
            Workspaces you create or open will show up here.
          </p>
        ) : (
          <ul className="mt-2">
            {recent.map((w) => (
              <li key={w.id} className="border-t border-black/5 first:border-t-0 dark:border-white/10">
                <Link
                  href={`/w/${w.id}`}
                  className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span className="flex-1 truncate">{w.title}</span>
                  <span className={`text-xs ${muted}`}>
                    {w.mode === "CODE" ? "Code" : "Prose"} · {timeAgo(w.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
