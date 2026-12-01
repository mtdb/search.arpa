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
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Keep the HTTP status message when a response is not JSON.
    }
    throw new Error(formatApiError(body, response.status));
  }
  return (await response.json()) as T;
}

function formatApiError(body: unknown, status: number): string {
  const fallback = `Request failed (${status})`;
  if (typeof body !== "object" || body === null) return fallback;

  const record = body as Record<string, unknown>;
  const message = textValue(record.message);
  if (message) return message;

  const detail = record.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map(formatValidationIssue).filter(Boolean);
    if (messages.length > 0) return messages.join("; ");
  }
  if (typeof detail === "object" && detail !== null) {
    const detailMessage = textValue(
      (detail as Record<string, unknown>).message,
    );
    if (detailMessage) return detailMessage;
  }
  return fallback;
}

function formatValidationIssue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return "";

  const issue = value as Record<string, unknown>;
  const message = textValue(issue.msg);
  if (!message) return "";
  const location = Array.isArray(issue.loc)
    ? issue.loc
        .filter(
          (part): part is string | number =>
            typeof part === "string" || typeof part === "number",
        )
        .filter((part) => part !== "body")
        .join(".")
    : "";
  return location ? `${location}: ${message}` : message;
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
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
