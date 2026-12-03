import type { Dispatch, SetStateAction } from "react";
import type { SearchPreparation } from "./search-preparation";
import type { SearchItem, SearchResponse } from "./types";

export type FailedSearchPreparation = Exclude<
  SearchPreparation,
  { status: "skip" } | { status: "ready" }
>;

export interface SearchPageSetters {
  setPage: (page: number) => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  setWarnings: (warnings: string[]) => void;
  setTotal: Dispatch<SetStateAction<number | null>>;
  setCursor: (cursor: string | null) => void;
  resetSelectionAnchor: () => void;
}

export interface SearchFailureSetters {
  clearExcludedResults: () => void;
  setError: (error: string | null) => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
}

/**
 * Applies a fetched page to the result state. Appending keeps the running
 * total; a fresh page replaces it.
 */
export function applySearchPageData(
  result: SearchResponse,
  reachedPage: number,
  append: boolean,
  setters: SearchPageSetters,
): void {
  setters.setPage(reachedPage);
  setters.setItems((previous) =>
    append ? [...previous, ...result.items] : result.items,
  );
  if (!append) setters.resetSelectionAnchor();
  setters.setWarnings(result.warnings);
  setters.setTotal((previous) => (append ? previous : result.total));
  setters.setCursor(result.next_cursor);
}

/**
 * Handles a search that could not run: an unavailable capability reports why
 * and clears stale results, while filters that exclude everything reset every
 * result facet.
 */
export function applySearchPreparationFailure(
  prepared: FailedSearchPreparation,
  append: boolean,
  setters: SearchFailureSetters,
): void {
  if (prepared.status === "unavailable") {
    setters.setError(prepared.reason);
    if (!append) setters.setItems([]);
    return;
  }
  setters.clearExcludedResults();
}
