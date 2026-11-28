"use client";

import { bookQueryKey, bookQueryOptions, cancelImproving, startImproving, type Book } from "@/lib/queries/book";
import type { DatabaseSource } from "@/lib/queries/database-sources";
import type { LlmConnection } from "@/lib/queries/llm-connections";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, LoaderCircle, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function statusLine(book: Book): { text: string; tone: "muted" | "warn" } | null {
  switch (book.status) {
    case "NONE":
      return null;
    case "RUNNING":
      return { text: `Improving accuracy: ${book.tablesDone ?? 0} of ${book.tablesTotal ?? 0} tables read`, tone: "muted" };
    case "READY":
      return book.stale
        ? { text: "The schema changed since accuracy was improved. Improve again to catch up.", tone: "warn" }
        : { text: `Accuracy improved: ${book.tablesTotal ?? 0} tables read`, tone: "muted" };
    case "PARTIAL":
      return { text: `Partly improved (${book.tablesDone ?? 0} of ${book.tablesTotal ?? 0} tables). ${book.lastError ?? ""}`.trim(), tone: "warn" };
    case "CANCELLED":
      return { text: `Stopped after ${book.tablesDone ?? 0} of ${book.tablesTotal ?? 0} tables.`, tone: "muted" };
    case "FAILED":
      return { text: book.lastError ?? "Improving accuracy failed.", tone: "warn" };
  }
}

/** "Improve accuracy" for one database: the button, its explanation dialog and the run's progress. */
export function ImproveAccuracy({ source, llmConnections }: { source: DatabaseSource; llmConnections: LlmConnection[] }) {
  const queryClient = useQueryClient();
  const { data: book } = useQuery({ ...bookQueryOptions(source.id), enabled: source.status === "READY" });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const usable = llmConnections.filter((connection) => connection.canStartChat);
  const [picked, setPicked] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The model the last run used, else the first usable one, until the user picks.
  const connectionId =
    picked || usable.find((connection) => connection.id === book?.llmConnectionId)?.id || usable[0]?.id || "";

  const start = useMutation({
    mutationFn: () => startImproving(source.id, connectionId),
    onSuccess: (next) => {
      queryClient.setQueryData(bookQueryKey(source.id), next);
      setOpen(false);
    },
  });
  const cancel = useMutation({
    mutationFn: () => cancelImproving(source.id),
    onSuccess: (next) => queryClient.setQueryData(bookQueryKey(source.id), next),
  });

  if (source.status !== "READY" || !book) return null;
  const running = book.status === "RUNNING";
  const line = statusLine(book);
  const percent = book.tablesTotal ? Math.round(((book.tablesDone ?? 0) / book.tablesTotal) * 100) : 0;

  return (
    <div className="mt-2 space-y-1.5">
      {line ? <p className={`text-xs ${line.tone === "warn" ? "text-secondary" : "text-on-surface-variant"}`}>{line.text}</p> : null}
      {running ? (
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-container" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Tables read">
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </div>
          <button type="button" onClick={() => cancel.mutate()} disabled={cancel.isPending} className="pod-btn-ghost px-2 py-1 text-xs">
            Stop
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="pod-btn-ghost px-3 py-1.5 text-xs">
          <Sparkles size={12} aria-hidden />
          Improve accuracy
        </button>
      )}

      {book.canViewPages && book.pages?.length ? <BookPages book={book} /> : null}

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        aria-labelledby={`improve-${source.id}`}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border bg-surface p-0 text-on-surface backdrop:bg-on-surface/35"
      >
        {open ? (
          <div className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 id={`improve-${source.id}`} className="font-headline text-xl">Improve accuracy</h3>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 hover:bg-surface-container" aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-on-surface-variant">
              Kakaw reads {source.label} table by table: what each table holds, what its columns and codes mean, and which tables join, even
              where no foreign key says so. Every answer on this database then starts from those notes.
            </p>
            <p className="text-sm text-on-surface-variant">
              It takes a few minutes, and longer on a local model. It uses some tokens from the model you pick, not many. You can keep
              chatting while it runs.
            </p>
            {usable.length === 0 ? (
              <p className="text-sm text-secondary">Add or turn on a model first.</p>
            ) : (
              <label className="block space-y-1.5">
                <span className="pod-label">Model</span>
                <select value={connectionId} onChange={(event) => setPicked(event.target.value)} className="pod-input py-2 text-sm">
                  {usable.map((connection) => (
                    <option key={connection.id} value={connection.id}>
                      {connection.label} · {connection.defaultModel}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {start.error ? <p className="text-sm text-secondary" role="alert">{start.error.message}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="pod-btn-ghost">
                Cancel
              </button>
              <button type="button" onClick={() => start.mutate()} disabled={!connectionId || start.isPending} className="pod-btn">
                {start.isPending ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : null}
                Start
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}

/** Read-only view of the notes, shown only to accounts allowed to debug them. */
function BookPages({ book }: { book: Book }) {
  return (
    <details className="rounded-lg border border-border px-3 py-2 text-xs">
      <summary className="flex cursor-pointer items-center gap-1.5 font-bold">
        <BookOpen size={12} aria-hidden />
        Notes ({book.pages!.length} tables, {book.tokensUsed?.toLocaleString("en")} tokens)
      </summary>
      <div className="mt-2 max-h-80 space-y-3 overflow-y-auto">
        {book.overview ? <p className="text-on-surface-variant">{book.overview}</p> : null}
        {book.pages!.map((page) => (
          <div key={`${page.schemaName ?? ""}.${page.name}`} className="space-y-1">
            <p className="font-mono font-bold">{page.name}</p>
            <p>{page.purpose}</p>
            {page.caveats.map((caveat) => (
              <p key={caveat} className="text-secondary">{caveat}</p>
            ))}
            <ul className="list-inside list-disc text-on-surface-variant">
              {page.columns.map((column) => (
                <li key={column.name}>
                  <span className="font-mono">{column.name}</span>: {column.meaning}
                </li>
              ))}
              {page.relations.map((relation) => (
                <li key={relation.sourceColumn}>
                  <span className="font-mono">{relation.sourceColumn}</span> joins {relation.targetTable}.{relation.targetColumn} ({Math.round(relation.matchRate * 100)}% match)
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
