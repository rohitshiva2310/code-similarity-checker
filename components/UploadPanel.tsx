"use client";

import { useRef, useState } from "react";
import { api, type Mode, type UploadResult } from "@/lib/client";
import { btnPrimary, card, input, muted } from "@/components/ui";

const MAX_FILE_BYTES = 200_000; // matches the server limit
const MAX_TOTAL_BYTES = 4_000_000; // Vercel rejects request bodies over ~4.5 MB
const MAX_FILES = 50;

export function UploadPanel({
  workspaceId,
  mode,
  hasSubmissions,
  onUploaded,
}: {
  workspaceId: string;
  mode: Mode;
  hasSubmissions: boolean;
  onUploaded: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [isTemplate, setIsTemplate] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: string[]; errors: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    setFiles((prev) => {
      const names = new Set(prev.map((f) => f.name + f.size));
      return [...prev, ...incoming.filter((f) => !names.has(f.name + f.size))];
    });
    setMessage(null);
  }

  async function upload() {
    const errors: string[] = [];
    if (files.length === 0 && !pasteText.trim()) errors.push("Add a file or paste some text first");
    if (files.length > MAX_FILES) errors.push(`At most ${MAX_FILES} files per upload`);
    const tooBig = files.filter((f) => f.size > MAX_FILE_BYTES);
    if (tooBig.length) errors.push(`Too large (max 200 KB each): ${tooBig.map((f) => f.name).join(", ")}`);
    const total = files.reduce((s, f) => s + f.size, 0) + pasteText.length;
    if (total > MAX_TOTAL_BYTES) errors.push("Upload is over 4 MB in total. Split it into smaller batches.");
    if (errors.length) {
      setMessage({ ok: [], errors });
      return;
    }

    const form = new FormData();
    for (const f of files) form.append("files", f);
    if (pasteText.trim()) {
      form.append("pasteText", pasteText);
      form.append("pasteName", pasteName.trim() || (mode === "CODE" ? "pasted.txt" : "pasted-text.txt"));
    }
    if (isTemplate) form.append("isTemplate", "true");

    setBusy(true);
    setMessage(null);
    try {
      const res = await api<UploadResult>(`/api/workspaces/${workspaceId}/submissions`, {
        method: "POST",
        body: form, // the browser sets the multipart Content-Type header itself
      });
      setMessage({
        ok: res.created.length ? [`Added ${res.created.length} submission${res.created.length > 1 ? "s" : ""}`] : [],
        errors: res.failed.map((f) => f.error),
      });
      setFiles([]);
      setPasteText("");
      setPasteName("");
      setIsTemplate(false);
      if (fileInput.current) fileInput.current.value = "";
      onUploaded();
    } catch (err) {
      setMessage({ ok: [], errors: [(err as Error).message] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="text-sm font-medium">Add submissions</h2>

      <div
        role="button"
        tabIndex={0}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`mt-3 cursor-pointer rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm transition ${
          dragging
            ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
            : "border-black/15 hover:border-black/30 dark:border-white/20 dark:hover:border-white/40"
        }`}
      >
        <p>
          Drop files here or <span className="text-blue-600 underline dark:text-blue-400">browse</span>
        </p>
        <p className={`mt-1 text-xs ${muted}`}>
          {mode === "CODE" ? ".c .cpp .java .py .js .ts .txt" : ".txt .md or any plain-text file"} · up to 50
          files, 200 KB each
        </p>
        <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
      </div>

      {files.length > 0 && (
        <ul className="mt-3 space-y-1">
          {files.map((f, i) => (
            <li key={f.name + f.size} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">{f.name}</span>
              <span className={`text-xs ${muted}`}>{(f.size / 1024).toFixed(1)} KB</span>
              <button
                className={`px-1 text-lg leading-none ${muted} hover:text-red-600`}
                onClick={() => setFiles(files.filter((_, j) => j !== i))}
                aria-label={`Remove ${f.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className={`mt-4 text-xs ${muted}`}>Or paste</p>
      <input
        className={`${input} mt-1`}
        placeholder={mode === "CODE" ? "alice.py" : "alice-essay.txt"}
        value={pasteName}
        onChange={(e) => setPasteName(e.target.value)}
        aria-label="Name for pasted text"
      />
      {mode === "CODE" && (
        <p className={`mt-1 text-xs ${muted}`}>The extension (.py, .cpp …) tells the checker which language it is.</p>
      )}
      <textarea
        className={`${input} mt-2 h-28 resize-y font-mono text-xs`}
        placeholder={mode === "CODE" ? "Paste code here" : "Paste text here"}
        value={pasteText}
        onChange={(e) => setPasteText(e.target.value)}
        aria-label="Pasted text"
      />

      <label className="mt-3 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={isTemplate}
          onChange={(e) => setIsTemplate(e.target.checked)}
        />
        <span>
          This is starter code
          <span className={`block text-xs ${muted}`}>
            Code everyone was given is ignored when scoring.
            {hasSubmissions && " Upload it before student files: earlier reports aren't recalculated."}
          </span>
        </span>
      </label>

      <button className={`${btnPrimary} mt-4 w-full`} onClick={upload} disabled={busy}>
        {busy ? "Uploading and comparing…" : "Upload and compare"}
      </button>

      {message && (
        <div className="mt-3 space-y-1 text-sm" role="status">
          {message.ok.map((m) => (
            <p key={m} className="text-green-700 dark:text-green-400">{m}</p>
          ))}
          {message.errors.map((m) => (
            <p key={m} className="text-red-600 dark:text-red-400">{m}</p>
          ))}
        </div>
      )}
    </section>
  );
}
