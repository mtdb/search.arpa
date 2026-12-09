import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef } from "react";
import {
  mimeTypesForView,
  mimeTypesMatchNoResults,
} from "./search-filter-utils";
import type { SearchUrlState } from "./search-url";
import {
  appendSearchUrlState,
  applySearchUrlState,
  isVisualSearchMode,
  rangeFilters,
  readSearchUrl,
} from "./search-url";
import type { Capabilities, Facets, SearchItem, Session } from "./types";
import type { SearchView } from "./useSearchController";

export type SearchFilters = {
  index_ids: number[];
  mime_types: string[];
  mime_types_match_none?: boolean;
  paths: string[];
  tags: string[];
  size_min: number | null;
  size_max: number | null;
  date_min: number | null;
  date_max: number | null;
};

export type SearchSort = "relevance" | "name" | "modified" | "size";

type SearchFunction = (
  term: string,
  view: SearchView,
  cursor?: string | null,
  append?: boolean,
  filters?: SearchFilters,
  sort?: SearchSort,
) => Promise<void>;

interface SearchNavigationOptions {
  session: Session | null;
  capabilities: Capabilities | null;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  view: SearchView;
  setView: Dispatch<SetStateAction<SearchView>>;
  facets: Facets | null;
  performSearch: SearchFunction;
  clearSelection: () => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  setWarnings: Dispatch<SetStateAction<string[]>>;
  filtersFor: (
    view: SearchView,
    mime?: string[],
    mimeMode?: "include" | "exclude",
    tags?: string[],
    index?: string,
  ) => SearchFilters;
  selectedIndex: string;
  selectedMime: string[];
  selectedMimeMode: "include" | "exclude";
  selectedTags: string[];
  selectedSort: SearchSort;
  selectedPath: string;
  selectedSizeMin: string;
  selectedSizeMax: string;
  selectedDateMin: string;
  selectedDateMax: string;
  setSelectedIndex: Dispatch<SetStateAction<string>>;
  setSelectedMime: Dispatch<SetStateAction<string[]>>;
  setSelectedMimeMode: Dispatch<SetStateAction<"include" | "exclude">>;
  setSelectedTags: Dispatch<SetStateAction<string[]>>;
  setSelectedSort: Dispatch<SetStateAction<SearchSort>>;
  setSelectedPath: Dispatch<SetStateAction<string>>;
  setSelectedSizeMin: Dispatch<SetStateAction<string>>;
  setSelectedSizeMax: Dispatch<SetStateAction<string>>;
  setSelectedDateMin: Dispatch<SetStateAction<string>>;
  setSelectedDateMax: Dispatch<SetStateAction<string>>;
}

export function useSearchNavigation(options: SearchNavigationOptions) {
  const initialSearchStarted = useRef(false);
  useInitialSearch(options, initialSearchStarted);
  useBrowserHistory(options, initialSearchStarted);
  return useCallback(
    (nextView: SearchView, sortOverride?: SearchSort, sizeOverride?: string) =>
      launchSearch(
        options,
        initialSearchStarted,
        nextView,
        sortOverride,
        sizeOverride,
      ),
    [options],
  );
}

function useInitialSearch(
  options: SearchNavigationOptions,
  started: MutableRefObject<boolean>,
) {
  const {
    session,
    capabilities,
    query,
    view,
    selectedSort,
    filtersFor,
    performSearch,
  } = options;
  useEffect(() => {
    if (
      started.current ||
      !shouldStartInitialSearch(session, capabilities, query, view)
    ) {
      return;
    }
    started.current = true;
    void performSearch(
      query,
      view,
      null,
      false,
      filtersFor(view),
      view === "large-files" ? "size" : selectedSort,
    );
  }, [
    capabilities,
    filtersFor,
    performSearch,
    query,
    selectedSort,
    session,
    view,
    started,
  ]);
}

function useBrowserHistory(
  options: SearchNavigationOptions,
  started: MutableRefObject<boolean>,
) {
  const {
    facets,
    setItems,
    setQuery,
    setSelectedIndex,
    setSelectedMime,
    setSelectedMimeMode,
    setSelectedTags,
    setSelectedSort,
    setSelectedPath,
    setSelectedSizeMin,
    setSelectedSizeMax,
    setSelectedDateMin,
    setSelectedDateMax,
    setView,
    clearSelection,
    performSearch,
  } = options;

  useEffect(() => {
    const onPopState = () => {
      const next = readSearchUrl();
      applySearchUrlState(next, {
        setQuery,
        setView,
        clearSelection,
        setSelectedIndex,
        setSelectedMime,
        setSelectedMimeMode,
        setSelectedTags,
        setSelectedSort,
        setSelectedPath,
        setSelectedSizeMin,
        setSelectedSizeMax,
        setSelectedDateMin,
        setSelectedDateMax,
      });
      if (!next.query && next.view !== "large-files") {
        setItems([]);
        return;
      }
      started.current = true;
      void performSearch(
        next.query,
        next.view,
        null,
        false,
        filtersFromUrlState(next, facets),
        next.view === "large-files" ? "size" : next.sort,
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [
    clearSelection,
    facets,
    performSearch,
    setItems,
    setQuery,
    setSelectedIndex,
    setSelectedMime,
    setSelectedMimeMode,
    setSelectedTags,
    setSelectedSort,
    setSelectedPath,
    setSelectedSizeMin,
    setSelectedSizeMax,
    setSelectedDateMin,
    setSelectedDateMax,
    setView,
    started,
  ]);
}

function launchSearch(
  options: SearchNavigationOptions,
  started: MutableRefObject<boolean>,
  nextView: SearchView,
  sortOverride?: SearchSort,
  sizeOverride?: string,
): void {
  const term = options.query.trim();
  if (!term && nextView !== "large-files" && options.view !== "large-files")
    return;
  const sort =
    sortOverride ??
    (options.view === "large-files" && nextView !== "large-files"
      ? "relevance"
      : options.selectedSort);
  const state = urlStateFromSelections(
    options,
    term,
    nextView,
    nextView === "large-files" ? "size" : sort,
  );
  if (sizeOverride !== undefined) {
    state.sizeMin = sizeOverride;
    options.setSelectedSizeMin(sizeOverride);
  }
  window.history.pushState({}, "", buildSearchUrl(state));
  options.setItems([]);
  options.setWarnings([]);
  options.clearSelection();
  options.setSelectedSort(state.sort);
  options.setView(nextView);
  if (!term && nextView !== "large-files") return;
  started.current = true;
  void options.performSearch(
    term,
    nextView,
    null,
    false,
    filtersFromSelections(options, nextView, state),
    state.sort,
  );
}

function urlStateFromSelections(
  options: SearchNavigationOptions,
  term: string,
  view: SearchView,
  sort: SearchSort,
): SearchUrlState {
  return {
    query: term,
    view,
    index: options.selectedIndex,
    mime: options.selectedMime,
    mimeMode: options.selectedMimeMode,
    tags: options.selectedTags,
    sort,
    path: options.selectedPath,
    sizeMin: options.selectedSizeMin,
    sizeMax: options.selectedSizeMax,
    dateMin: options.selectedDateMin,
    dateMax: options.selectedDateMax,
  };
}

function filtersFromSelections(
  options: SearchNavigationOptions,
  view: SearchView,
  state: SearchUrlState,
): SearchFilters {
  return {
    ...options.filtersFor(
      view,
      state.mime,
      state.mimeMode,
      state.tags,
      state.index,
    ),
    ...rangeFilters(state),
    ...(state.view === "large-files"
      ? { size_min: Math.max(Number(state.sizeMin) || 0, 100_000_000) }
      : {}),
  };
}

function buildSearchUrl(state: SearchUrlState): string {
  const params = new URLSearchParams({ q: state.query });
  if (state.view !== "all") params.set("view", state.view);
  if (state.view === "images" && isVisualSearchMode()) {
    params.set("mode", "visual");
  }
  appendSearchUrlState(params, state);
  return `/search?${params.toString()}`;
}

function shouldStartInitialSearch(
  session: Session | null,
  capabilities: Capabilities | null,
  query: string,
  view: SearchView,
): boolean {
  return Boolean(
    session?.authenticated &&
      capabilities?.features.lexical_search &&
      (query || view === "large-files") &&
      window.location.pathname === "/search",
  );
}

/**
 * Rebuilds filters from a history entry: MIME options come from the known
 * facets, privacy restricts tags to PII, and ranges include both bounds.
 */
export function filtersFromUrlState(
  state: SearchUrlState,
  facets: Facets | null,
): SearchFilters {
  const mimeTypes = (facets?.mime_types ?? []).map(
    (option) => option.mime_type,
  );
  const mimeTypesMatchNone = mimeTypesMatchNoResults(
    mimeTypes,
    state.view,
    state.mime,
    state.mimeMode,
  );
  return {
    index_ids: state.index ? [Number(state.index)] : [],
    mime_types: mimeTypesForView(
      mimeTypes,
      state.view,
      state.mime,
      state.mimeMode,
    ),
    ...(mimeTypesMatchNone ? { mime_types_match_none: true } : {}),
    tags:
      state.view === "privacy"
        ? state.tags.filter((tag) => tag.startsWith("pii."))
        : state.tags,
    ...rangeFilters(state),
    ...(state.view === "large-files"
      ? { size_min: Math.max(Number(state.sizeMin) || 0, 100_000_000) }
      : {}),
  };
}
