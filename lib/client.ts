/**
 * lib/client.ts — helpers used by the PAGES (browser side).
 * Types mirror the JSON our API routes return.
 */
import { useSyncExternalStore } from "react";

export type Mode = "CODE" | "PROSE";

export interface WorkspaceInfo {
  id: string;
  title: string;
  mode: Mode;
  kSize: number;
  windowSize: number;
  createdAt: string;
}

export interface SubmissionInfo {
  id: string;
  filename: string;
  language: string;
  tokenCount: number;
  fingerprintCount: number;
  isTemplate: boolean;
  createdAt: string;
}

export interface ReportRow {
  id: string;
  maxScore: number;
  scoreA: number;
  scoreB: number;
  jaccard: number;
  matchedCount: number;
  submissionA: { id: string; filename: string };
  submissionB: { id: string; filename: string };
}

export interface WorkspaceData {
  workspace: WorkspaceInfo;
  submissions: SubmissionInfo[];
  reports: ReportRow[]; // top 500, highest first
  reportCount: number; // total number of pairs
}

export interface Span {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

export interface ReportDetail {
  id: string;
  maxScore: number;
  scoreA: number;
  scoreB: number;
  jaccard: number;
  matchedCount: number;
  matchedSpans: Span[];
  workspace: { id: string; title: string; mode: Mode };
  submissionA: { id: string; filename: string; language: string; rawContent: string };
  submissionB: { id: string; filename: string; language: string; rawContent: string };
}

export interface UploadResult {
  created: { id: string; filename: string }[];
  failed: { filename: string; error: string }[];
}

/** fetch() + JSON + turns API errors ({ error: "..." }) into thrown Errors. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok && !(body && "created" in body)) {
    const err = new Error(body?.error ?? `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

// ─────────────── Scores → colors (red ≥ 70%, amber 40–69%, green < 40%) ───────────────

export const pct = (x: number) => `${Math.round(x * 100)}%`;

export function scoreClasses(score: number): string {
  if (score >= 0.7) return "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200";
  if (score >= 0.4) return "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
  return "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200";
}

// ─────────────── "Your workspaces" list, remembered in this browser ───────────────
// No accounts, so the browser keeps the list. Wrapped in try/catch because
// localStorage can be unavailable (private mode, blocked storage, server render).

const KEY = "similarity-checker:workspaces";
const EMPTY: RecentWorkspace[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedList: RecentWorkspace[] = EMPTY;

/** React hook: the remembered list, re-rendering when it changes. */
export function useRecentWorkspaces(): RecentWorkspace[] {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => {
      // must return the SAME array until storage actually changes
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(KEY);
      } catch {}
      if (raw !== cachedRaw) {
        cachedRaw = raw;
        cachedList = loadRecent();
      }
      return cachedList;
    },
    () => EMPTY, // on the server there is no localStorage
  );
}

export interface RecentWorkspace {
  id: string;
  title: string;
  mode: Mode;
  createdAt: string;
}

export function loadRecent(): RecentWorkspace[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveRecent(list: RecentWorkspace[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
  } catch {
    /* storage unavailable — the app still works, it just won't remember */
  }
  listeners.forEach((fn) => fn());
}

export function rememberWorkspace(ws: RecentWorkspace) {
  saveRecent([ws, ...loadRecent().filter((w) => w.id !== ws.id)]);
}

export function forgetWorkspace(id: string) {
  saveRecent(loadRecent().filter((w) => w.id !== id));
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
