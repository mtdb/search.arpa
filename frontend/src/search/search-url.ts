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
