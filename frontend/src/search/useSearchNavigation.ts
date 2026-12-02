import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef } from "react";
import { mimeTypesForView } from "./search-filter-utils";
import type { Capabilities, Facets, SearchItem, Session } from "./types";
import type { SearchView } from "./useSearchController";

export type SearchFilters = {
  index_ids: number[];
  mime_types: string[];
  paths: string[];
  tags: string[];
  size_min: number | null;
  size_max: number | null;
  date_min: number | null;
  date_max: number | null;
};

export type SearchSort = "relevance" | "name" | "modified" | "size";

export type SearchUrlState = {
  query: string;
  view: SearchView;
  index: string;
  mime: string[];
  mimeMode: "include" | "exclude";
  tags: string[];
  sort: SearchSort;
  path: string;
  sizeMin: string;
  sizeMax: string;
  dateMin: string;
  dateMax: string;
};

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
    (nextView: SearchView, sortOverride?: SearchSort) =>
      launchSearch(options, initialSearchStarted, nextView, sortOverride),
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
      !shouldStartInitialSearch(session, capabilities, query)
    )
      return;
    started.current = true;
    void performSearch(
      query,
      view,
      null,
      false,
      filtersFor(view),
      selectedSort,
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
      setQuery(next.query);
      setView(next.view);
      clearSelection();
      setSelectedIndex(next.index);
      setSelectedMime(next.mime);
      setSelectedMimeMode(next.mimeMode);
      setSelectedTags(next.tags);
      setSelectedSort(next.sort);
      setSelectedPath(next.path);
      setSelectedSizeMin(next.sizeMin);
      setSelectedSizeMax(next.sizeMax);
      setSelectedDateMin(next.dateMin);
      setSelectedDateMax(next.dateMax);
      if (!next.query) {
        setItems([]);
        return;
      }
      started.current = true;
      void performSearch(
        next.query,
        next.view,
        null,
        false,
        {
          index_ids: next.index ? [Number(next.index)] : [],
          mime_types: mimeTypesForView(
            (facets?.mime_types ?? []).map((option) => option.mime_type),
            next.view,
            next.mime,
            next.mimeMode,
          ),
          tags:
            next.view === "privacy"
              ? next.tags.filter((tag) => tag.startsWith("pii."))
              : next.tags,
          paths: next.path ? [next.path] : [],
          size_min: parseNonNegativeInteger(next.sizeMin),
          size_max: parseNonNegativeInteger(next.sizeMax),
          date_min: dateStartEpoch(next.dateMin),
          date_max: dateEndEpoch(next.dateMax),
        },
        next.sort,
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
): void {
  const {
    query,
    view,
    setView,
    setItems,
    setWarnings,
    clearSelection,
    setSelectedIndex,
    setSelectedMime,
    setSelectedMimeMode,
    setSelectedTags,
    setSelectedSort,
    selectedIndex,
    selectedMime,
    selectedMimeMode,
    selectedTags,
    selectedSort,
    selectedPath,
    selectedSizeMin,
    selectedSizeMax,
    selectedDateMin,
    selectedDateMax,
    filtersFor,
    performSearch,
  } = options;
  const term = query.trim();
  if (!term) return;
  const changed = nextView !== view;
  const index = nextView === view ? selectedIndex : "";
  const mime = nextView === view ? selectedMime : [];
  const mimeMode = nextView === view ? selectedMimeMode : "include";
  const tags = nextView === view ? selectedTags : [];
  const sort = sortOverride ?? selectedSort;
  window.history.pushState(
    {},
    "",
    buildSearchUrl({
      query: term,
      view: nextView,
      index,
      mime,
      mimeMode,
      tags,
      sort,
      path: selectedPath,
      sizeMin: selectedSizeMin,
      sizeMax: selectedSizeMax,
      dateMin: selectedDateMin,
      dateMax: selectedDateMax,
    }),
  );
  setItems([]);
  setWarnings([]);
  clearSelection();
  if (changed) {
    setSelectedMime([]);
    setSelectedMimeMode("include");
    setSelectedTags([]);
    setSelectedIndex("");
  }
  if (sortOverride) setSelectedSort(sortOverride);
  setView(nextView);
  started.current = true;
  void performSearch(
    term,
    nextView,
    null,
    false,
    {
      ...filtersFor(
        nextView,
        changed ? [] : selectedMime,
        changed ? "include" : selectedMimeMode,
        changed ? [] : selectedTags,
        changed ? "" : selectedIndex,
      ),
      paths: selectedPath ? [selectedPath] : [],
      size_min: parseNonNegativeInteger(selectedSizeMin),
      size_max: parseNonNegativeInteger(selectedSizeMax),
      date_min: dateStartEpoch(selectedDateMin),
      date_max: dateEndEpoch(selectedDateMax),
    },
    sort,
  );
}

function buildSearchUrl(state: SearchUrlState): string {
  const params = new URLSearchParams({ q: state.query });
  if (state.view !== "all") params.set("view", state.view);
  if (
    state.view === "images" &&
    new URLSearchParams(window.location.search).get("mode") === "visual"
  ) {
    params.set("mode", "visual");
  }
  if (state.index) params.set("index_id", state.index);
  for (const mime of state.mime) params.append("mime_type", mime);
  if (state.mimeMode === "exclude" && state.mime.length) params.set("mime_mode", "exclude");
  for (const tag of state.tags) params.append("tag", tag);
  if (state.sort !== "relevance") params.set("sort", state.sort);
  if (state.path) params.set("path", state.path);
  if (state.sizeMin) params.set("size_min", state.sizeMin);
  if (state.sizeMax) params.set("size_max", state.sizeMax);
  if (state.dateMin) params.set("date_min", state.dateMin);
  if (state.dateMax) params.set("date_max", state.dateMax);
  return `/search?${params.toString()}`;
}

function shouldStartInitialSearch(
  session: Session | null,
  capabilities: Capabilities | null,
  query: string,
): boolean {
  return Boolean(
    session?.authenticated &&
      capabilities?.features.lexical_search &&
      query &&
      window.location.pathname === "/search",
  );
}

export function readSearchUrl(): SearchUrlState {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  const index = params.get("index_id") ?? "";
  return {
    query: params.get("q") ?? "",
    view:
      view === "images" || view === "documents" || view === "privacy"
        ? view
        : "all",
    index: /^\d+$/.test(index) ? index : "",
    mime: [...new Set(params.getAll("mime_type").filter(Boolean))],
    mimeMode: params.get("mime_mode") === "exclude" ? "exclude" : "include",
    tags: params.getAll("tag"),
    sort: parseSort(params.get("sort")),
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

function parseSort(value: string | null): SearchSort {
  return value === "name" || value === "modified" || value === "size"
    ? value
    : "relevance";
}
