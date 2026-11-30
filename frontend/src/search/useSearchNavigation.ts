import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef } from "react";
import type { Capabilities, Facets, SearchItem, Session } from "./types";
import type { SearchView } from "./useSearchController";

export type SearchFilters = {
  index_ids: number[];
  mime_types: string[];
  tags: string[];
};

export type SearchSort = "relevance" | "name" | "modified" | "size";

export type SearchUrlState = {
  query: string;
  view: SearchView;
  index: string;
  mime: string;
  tags: string[];
  sort: SearchSort;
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
    mime?: string,
    tags?: string[],
    index?: string,
  ) => SearchFilters;
  selectedIndex: string;
  selectedMime: string;
  selectedTags: string[];
  selectedSort: SearchSort;
  setSelectedIndex: Dispatch<SetStateAction<string>>;
  setSelectedMime: Dispatch<SetStateAction<string>>;
  setSelectedTags: Dispatch<SetStateAction<string[]>>;
  setSelectedSort: Dispatch<SetStateAction<SearchSort>>;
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
  const { session, capabilities, query, view, selectedSort, performSearch } =
    options;
  useEffect(() => {
    if (
      started.current ||
      !shouldStartInitialSearch(session, capabilities, query)
    )
      return;
    started.current = true;
    void performSearch(query, view, null, false, undefined, selectedSort);
  }, [
    capabilities,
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
    setSelectedTags,
    setSelectedSort,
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
      setSelectedTags(next.tags);
      setSelectedSort(next.sort);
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
          mime_types: next.mime
            ? [next.mime]
            : viewMimeTypes(facets, next.view),
          tags:
            next.view === "privacy"
              ? next.tags.filter((tag) => tag.startsWith("pii."))
              : next.tags,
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
    setSelectedTags,
    setSelectedSort,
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
    setSelectedTags,
    setSelectedSort,
    selectedIndex,
    selectedMime,
    selectedTags,
    selectedSort,
    filtersFor,
    performSearch,
  } = options;
  const term = query.trim();
  if (!term) return;
  const changed = nextView !== view;
  const index = nextView === view ? selectedIndex : "";
  const mime = nextView === view ? selectedMime : "";
  const tags = nextView === view ? selectedTags : [];
  const sort = sortOverride ?? selectedSort;
  window.history.pushState(
    {},
    "",
    buildSearchUrl(term, nextView, index, mime, tags, sort),
  );
  setItems([]);
  setWarnings([]);
  clearSelection();
  if (changed) {
    setSelectedMime("");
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
    filtersFor(
      nextView,
      changed ? "" : selectedMime,
      changed ? [] : selectedTags,
      changed ? "" : selectedIndex,
    ),
    sort,
  );
}

function buildSearchUrl(
  query: string,
  view: SearchView,
  index: string,
  mime: string,
  tags: string[],
  sort: SearchSort,
): string {
  const params = new URLSearchParams({ q: query });
  if (view !== "all") params.set("view", view);
  if (index) params.set("index_id", index);
  if (mime) params.set("mime_type", mime);
  for (const tag of tags) params.append("tag", tag);
  if (sort !== "relevance") params.set("sort", sort);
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
    mime: params.get("mime_type") ?? "",
    tags: params.getAll("tag"),
    sort: parseSort(params.get("sort")),
  };
}

function parseSort(value: string | null): SearchSort {
  return value === "name" || value === "modified" || value === "size"
    ? value
    : "relevance";
}

function viewMimeTypes(facets: Facets | null, view: SearchView): string[] {
  return (facets?.mime_types ?? [])
    .map((option) => option.mime_type)
    .filter((mime) => {
      if (view === "images") return mime.startsWith("image/");
      if (view === "documents") return !mime.startsWith("image/");
      return true;
    });
}
