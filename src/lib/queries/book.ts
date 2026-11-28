import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { readApiErrorResponse } from "@/lib/api-error";

export type BookStatus = "NONE" | "RUNNING" | "PARTIAL" | "READY" | "FAILED" | "CANCELLED";

export type BookPage = {
  schemaName?: string | null;
  name: string;
  purpose: string;
  caveats: string[];
  columns: Array<{ name: string; meaning: string }>;
  relations: Array<{ sourceColumn: string; targetTable: string; targetColumn: string; matchRate: number }>;
  exampleQuestions: string[];
  source: "LLM" | "HUMAN";
  updatedAt: string;
};

/** What "Improve accuracy" has learned about one database (GET /database-sources/:id/book). */
export type Book = {
  status: BookStatus;
  tablesTotal?: number;
  tablesDone?: number;
  tokensUsed?: number;
  tokenLimit: number;
  startedAt?: string;
  finishedAt?: string | null;
  lastError?: string | null;
  llmConnectionId?: string | null;
  stale?: boolean;
  fullRunsLeftToday: number;
  canViewPages: boolean;
  overview?: string | null;
  pages?: BookPage[];
};

export const bookQueryKey = (sourceId: string) => ["database-sources", sourceId, "book"] as const;

async function request(path: string, init: RequestInit | undefined, fallback: string): Promise<Book> {
  const response = await apiFetch(path, { cache: "no-store", ...init });
  if (!response.ok) {
    const error = await readApiErrorResponse(response, fallback);
    throw new Error(error.message);
  }
  return (await response.json()) as Book;
}

export function bookQueryOptions(sourceId: string) {
  return queryOptions({
    queryKey: bookQueryKey(sourceId),
    queryFn: () => request(`/api/database-sources/${sourceId}/book`, undefined, "Unable to load this database's knowledge."),
    retry: false,
    // Progress while a run reads the tables.
    refetchInterval: (query) => (query.state.data?.status === "RUNNING" ? 2000 : false),
  });
}

export function startImproving(sourceId: string, llmConnectionId: string) {
  return request(
    `/api/database-sources/${sourceId}/book`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ llmConnectionId }) },
    "Unable to start improving this database.",
  );
}

export function cancelImproving(sourceId: string) {
  return request(`/api/database-sources/${sourceId}/book/cancel`, { method: "POST" }, "Unable to stop.");
}
