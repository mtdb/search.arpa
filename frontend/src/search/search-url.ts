import type { SearchView } from "./useSearchController";

export type SearchUrlState = {
  query: string;
  view: SearchView;
  index: string;
  mime: string[];
  mimeMode: "include" | "exclude";
  tags: string[];
  sort: "relevance" | "name" | "modified" | "size";
  path: string;
  sizeMin: string;
  sizeMax: string;
  dateMin: string;
  dateMax: string;
};

/** Visual search is a mode of the image view carried in the query string. */
export function isVisualSearchMode(
  search: string = window.location.search,
): boolean {
  return new URLSearchParams(search).get("mode") === "visual";
}

export function appendSearchUrlState(
  params: URLSearchParams,
  state: SearchUrlState,
): void {
  appendSelectionParams(params, state);
  appendSortAndRangeParams(params, state);
}

function appendSelectionParams(
  params: URLSearchParams,
  state: SearchUrlState,
): void {
  if (state.index) params.set("index_id", state.index);
  for (const mime of state.mime) params.append("mime_type", mime);
  if (state.mimeMode === "exclude" && state.mime.length)
    params.set("mime_mode", "exclude");
  for (const tag of state.tags) params.append("tag", tag);
}

function appendSortAndRangeParams(
  params: URLSearchParams,
  state: SearchUrlState,
): void {
  if (state.sort !== "relevance") params.set("sort", state.sort);
  if (state.path) params.set("path", state.path);
  if (state.sizeMin) params.set("size_min", state.sizeMin);
  if (state.sizeMax) params.set("size_max", state.sizeMax);
  if (state.dateMin) params.set("date_min", state.dateMin);
  if (state.dateMax) params.set("date_max", state.dateMax);
}

export function readSearchUrl(): SearchUrlState {
  return parseSearchUrlState(window.location.search);
}

export function parseSearchUrlState(search: string): SearchUrlState {
  const params = new URLSearchParams(search);
  const view = params.get("view");
  const index = params.get("index_id") ?? "";
  return {
    query: params.get("q") ?? "",
    view:
      view === "images" ||
      view === "documents" ||
      view === "privacy" ||
      view === "large-files"
        ? view
        : "all",
    index: /^\d+$/.test(index) ? index : "",
    mime: [...new Set(params.getAll("mime_type").filter(Boolean))],
    mimeMode: params.get("mime_mode") === "exclude" ? "exclude" : "include",
    tags: params.getAll("tag"),
    sort: view === "large-files" ? "size" : parseSort(params.get("sort")),
    path: params.get("path") ?? "",
    sizeMin: parseIntegerInput(params.get("size_min")),
    sizeMax: parseIntegerInput(params.get("size_max")),
    dateMin: parseDateInput(params.get("date_min")),
    dateMax: parseDateInput(params.get("date_max")),
  };
}

function parseIntegerInput(value: string | null): string {
  if (value === null || !/^\d+$/.test(value)) return "";
  return Number.isSafeInteger(Number(value)) ? value : "";
}

function parseDateInput(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) return "";
  return new Date(timestamp).toISOString().slice(0, 10) === value ? value : "";
}

function parseSort(value: string | null): SearchUrlState["sort"] {
  return value === "name" || value === "modified" || value === "size"
    ? value
    : "relevance";
}

type UrlStateSetter<T> = (value: T) => void;

export interface SearchUrlApplier {
  setQuery: UrlStateSetter<string>;
  setView: UrlStateSetter<SearchView>;
  clearSelection: () => void;
  setSelectedIndex: UrlStateSetter<string>;
  setSelectedMime: UrlStateSetter<string[]>;
  setSelectedMimeMode: UrlStateSetter<"include" | "exclude">;
  setSelectedTags: UrlStateSetter<string[]>;
  setSelectedSort: UrlStateSetter<SearchUrlState["sort"]>;
  setSelectedPath: UrlStateSetter<string>;
  setSelectedSizeMin: UrlStateSetter<string>;
  setSelectedSizeMax: UrlStateSetter<string>;
  setSelectedDateMin: UrlStateSetter<string>;
  setSelectedDateMax: UrlStateSetter<string>;
}

/** Applies a history entry to the query, view and filter state. */
export function applySearchUrlState(
  state: SearchUrlState,
  apply: SearchUrlApplier,
): void {
  apply.setQuery(state.query);
  apply.setView(state.view);
  apply.clearSelection();
  apply.setSelectedIndex(state.index);
  apply.setSelectedMime(state.mime);
  apply.setSelectedMimeMode(state.mimeMode);
  apply.setSelectedTags(state.tags);
  apply.setSelectedSort(state.sort);
  apply.setSelectedPath(state.path);
  apply.setSelectedSizeMin(state.sizeMin);
  apply.setSelectedSizeMax(state.sizeMax);
  apply.setSelectedDateMin(state.dateMin);
  apply.setSelectedDateMax(state.dateMax);
}

export type SearchRangeFilters = {
  paths: string[];
  size_min: number | null;
  size_max: number | null;
  date_min: number | null;
  date_max: number | null;
};

type RangeSelection = Pick<
  SearchUrlState,
  "path" | "sizeMin" | "sizeMax" | "dateMin" | "dateMax"
>;

/** Converts path and range inputs into inclusive filter bounds. */
export function rangeFilters(selection: RangeSelection): SearchRangeFilters {
  return {
    paths: selection.path ? [selection.path] : [],
    size_min: parseNonNegativeInteger(selection.sizeMin),
    size_max: parseNonNegativeInteger(selection.sizeMax),
    date_min: dateStartEpoch(selection.dateMin),
    date_max: dateEndEpoch(selection.dateMax),
  };
}

export function parseNonNegativeInteger(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

export function dateStartEpoch(value: string): number | null {
  if (!value) return null;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) return null;
  if (new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return timestamp / 1000;
}

export function dateEndEpoch(value: string): number | null {
  const start = dateStartEpoch(value);
  return start === null ? null : start + 86_399;
}
