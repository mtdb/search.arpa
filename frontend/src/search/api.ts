import type {
  Capabilities,
  Facets,
  IndexStatus,
  Operation,
  Preview,
  SearchResponse,
  Session,
  TrashReview,
} from "./types";
import type { SearchSort } from "./useSearchNavigation";

type ApiError = { detail?: string; message?: string };

async function request<T>(
  path: string,
  csrfToken: string | null,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const error = (await response.json()) as ApiError;
      message = error.message ?? error.detail ?? message;
    } catch {
      // Keep the HTTP status message when a response is not JSON.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export const api = {
  session: () => request<Session>("/api/session", null),
  login: (secret: string) =>
    request<{ authenticated: boolean }>("/api/login", null, {
      method: "POST",
      body: JSON.stringify({ secret }),
    }),
  logout: (csrf: string) =>
    request<{ authenticated: boolean }>("/api/logout", csrf, {
      method: "POST",
    }),
  capabilities: (csrf: string) =>
    request<Capabilities>("/api/capabilities", csrf),
  indexStatus: (csrf: string) =>
    request<IndexStatus>("/api/index/status", csrf),
  reconcile: (csrf: string) =>
    request<{ checked: number; reconciled: number; pending: number }>(
      "/api/reconcile",
      csrf,
      { method: "POST", body: JSON.stringify({}) },
    ),
  refresh: (csrf: string) =>
    request<{ status: "completed" }>("/api/refresh", csrf, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  facets: (csrf: string) =>
    request<Facets>("/api/facets", csrf, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  loadSearchContext: async (csrf: string) =>
    Promise.all([
      request<Capabilities>("/api/capabilities", csrf),
      request<Facets>("/api/facets", csrf, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      request<IndexStatus>("/api/index/status", csrf),
    ]),
  search: (
    csrf: string,
    query: string,
    filters: Record<string, unknown>,
    cursor: string | null,
    sort: SearchSort,
    signal?: AbortSignal,
  ) =>
    request<SearchResponse>("/api/search", csrf, {
      method: "POST",
      body: JSON.stringify({ query, filters, cursor, sort }),
      signal,
    }),
  preview: (csrf: string, ref: string) =>
    request<Preview>(`/api/files/${encodeURIComponent(ref)}/preview`, csrf),
  prepareTrash: (csrf: string, refs: string[]) =>
    request<TrashReview>("/api/trash/prepare", csrf, {
      method: "POST",
      body: JSON.stringify({ refs }),
    }),
  commitTrash: (csrf: string, intentId: string, idempotencyKey: string) =>
    request<Operation>("/api/trash/commit", csrf, {
      method: "POST",
      body: JSON.stringify({
        intent_id: intentId,
        idempotency_key: idempotencyKey,
      }),
    }),
  operation: (csrf: string, operationId: string) =>
    request<Operation>(
      `/api/operations/${encodeURIComponent(operationId)}`,
      csrf,
    ),
};
