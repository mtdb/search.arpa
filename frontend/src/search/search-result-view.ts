import type { SearchItem } from "./types";
import type { SearchView } from "./useSearchController";

/** Presentation model for one line of feedback above the result list. */
export type ResultMessage = {
  id: string;
  text: string;
  tone: "error" | "quiet";
  role?: "alert" | "status";
  live?: "polite";
};

export interface ResultMessageInput {
  error: string | null;
  warnings: string[];
  view: SearchView;
  privacyTagCount: number;
  selectedTags: string[];
  loading: boolean;
  itemCount: number;
  query: string;
}

/**
 * Builds the user-visible feedback lines in a fixed order: errors, warnings,
 * privacy guidance, loading and the empty state.
 */
export function buildResultMessages(
  input: ResultMessageInput,
): ResultMessage[] {
  return [
    ...errorMessages(input.error),
    ...warningMessages(input.warnings),
    ...privacyMessages(input),
    ...statusMessages(input),
  ];
}

function errorMessages(error: string | null): ResultMessage[] {
  if (!error) return [];
  return [{ id: "error", text: error, tone: "error", role: "alert" }];
}

function warningMessages(warnings: string[]): ResultMessage[] {
  return warnings.map((warning, index) => ({
    id: `warning-${index}`,
    text: warning,
    tone: "quiet",
    role: "status",
  }));
}

function privacyMessages({
  view,
  privacyTagCount,
  selectedTags,
}: ResultMessageInput): ResultMessage[] {
  if (view !== "privacy") return [];
  if (privacyTagCount === 0) {
    return [
      {
        id: "privacy-unavailable",
        text: "No PII tags are available; detection coverage is unknown.",
        tone: "quiet",
      },
    ];
  }
  if (selectedTags.length > 0) return [];
  return [
    {
      id: "privacy-all",
      text: "Showing all files with PII tags. Choose a PII tag in Filters to narrow the results.",
      tone: "quiet",
    },
  ];
}

function statusMessages({
  loading,
  error,
  itemCount,
  query,
  view,
}: ResultMessageInput): ResultMessage[] {
  if (loading) {
    return [
      { id: "loading", text: "Searching…", tone: "quiet", live: "polite" },
    ];
  }
  if (error || itemCount > 0 || (!query && view !== "large-files")) return [];
  return [
    {
      id: "empty",
      text: "No matching files. Try another term.",
      tone: "quiet",
    },
  ];
}

export interface PageNumberInput {
  page: number;
  total: number | null;
  pageSize: number;
  hasNextPage: boolean;
}

/**
 * Returns at most seven consecutive page numbers around the current page.
 * Without a known total the window ends at the page after the current one,
 * because a cursor only proves that one more page exists.
 */
export function visiblePageNumbers({
  page,
  total,
  pageSize,
  hasNextPage,
}: PageNumberInput): number[] {
  const lastPage =
    total !== null && total > 0
      ? Math.max(page, Math.ceil(total / pageSize))
      : page + (hasNextPage ? 1 : 0);
  const count = Math.min(7, Math.max(page, lastPage));
  return Array.from(
    { length: count },
    (_, index) => Math.max(1, page - 3) + index,
  );
}

export function resultCountLabel(
  total: number | null,
  tagged: boolean,
): { text: string; suffixes: string[] } {
  const suffixes: string[] = [];
  if (total === null) suffixes.push("total unknown");
  if (tagged) suffixes.push("tagged results");
  return {
    text:
      total === null
        ? "Results"
        : `${total.toLocaleString()} result${total === 1 ? "" : "s"}`,
    suffixes,
  };
}

export function displayText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

const SIZE_UNITS = ["KB", "MB", "GB", "TB"] as const;

export function formatSize(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value < 1024) return `${value} B`;
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < SIZE_UNITS.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${SIZE_UNITS[unit]}`;
}

export function formatModifiedDate(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toLocaleDateString();
}

type MetadataItem = Pick<
  SearchItem,
  "display_path" | "mime_type" | "size_bytes" | "modified_at"
>;

export function formatTextMetadata(
  item: MetadataItem,
  includeSize = true,
): string {
  return [
    displayText(item.display_path),
    displayText(item.mime_type),
    includeSize ? formatSize(item.size_bytes) : null,
    formatModifiedDate(item.modified_at),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formatImageMetadata(item: MetadataItem): string {
  return [
    formatSize(item.size_bytes) ?? item.mime_type,
    formatModifiedDate(item.modified_at),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formatSelectionSummary(
  items: Pick<SearchItem, "size_bytes">[],
): string {
  const totalBytes = items.reduce(
    (sum, item) => sum + (item.size_bytes ?? 0),
    0,
  );
  return `${items.length} selected · ${formatSize(totalBytes) ?? "size unknown"}`;
}
