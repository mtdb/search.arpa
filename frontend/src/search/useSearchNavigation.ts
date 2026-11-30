import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef } from "react";
import type { Capabilities, Facets, SearchItem, Session } from "./types";
import type { SearchView } from "./useSearchController";

export type SearchFilters = {
  index_ids: number[];
  mime_types: string[];
  tags: string[];
};

export type SearchUrlState = {
  query: string;
  view: SearchView;
  index: string;
  mime: string;
  tags: string[];
};

type SearchFunction = (
  term: string,
  view: SearchView,
  cursor?: string | null,
  append?: boolean,
  filters?: SearchFilters,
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
  setSelectedIndex: Dispatch<SetStateAction<string>>;
  setSelectedMime: Dispatch<SetStateAction<string>>;
  setSelectedTags: Dispatch<SetStateAction<string[]>>;
}

export function useSearchNavigation(options: SearchNavigationOptions) {
  const initialSearchStarted = useRef(false);
  useInitialSearch(options, initialSearchStarted);
  useBrowserHistory(options, initialSearchStarted);
  return useCallback(
    (nextView: SearchView) =>
      launchSearch(options, initialSearchStarted, nextView),
    [options],
  );
}

function useInitialSearch(
  options: SearchNavigationOptions,
  started: MutableRefObject<boolean>,
) {
  const { session, capabilities, query, view, performSearch } = options;
  useEffect(() => {
    if (
      started.current ||
      !shouldStartInitialSearch(session, capabilities, query)
    )
      return;
    started.current = true;
    void performSearch(query, view);
  }, [capabilities, performSearch, query, session, view, started]);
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
      if (!next.query) {
        setItems([]);
        return;
      }
      started.current = true;
      void performSearch(next.query, next.view, null, false, {
        index_ids: next.index ? [Number(next.index)] : [],
        mime_types: next.mime ? [next.mime] : viewMimeTypes(facets, next.view),
        tags:
          next.view === "privacy"
            ? next.tags.filter((tag) => tag.startsWith("pii."))
            : next.tags,
      });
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
    setView,
    started,
  ]);
}

function launchSearch(
  options: SearchNavigationOptions,
  started: MutableRefObject<boolean>,
  nextView: SearchView,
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
    selectedIndex,
    selectedMime,
    selectedTags,
    filtersFor,
    performSearch,
  } = options;
  const term = query.trim();
  if (!term) return;
  const params = new URLSearchParams({ q: term });
  if (nextView !== "all") params.set("view", nextView);
  const index = nextView === view ? selectedIndex : "";
  const mime = nextView === view ? selectedMime : "";
  const tags = nextView === view ? selectedTags : [];
  if (index) params.set("index_id", index);
  if (mime) params.set("mime_type", mime);
  for (const tag of tags) params.append("tag", tag);
  window.history.pushState({}, "", `/search?${params.toString()}`);
  setItems([]);
  setWarnings([]);
  clearSelection();
  const changed = nextView !== view;
  if (changed) {
    setSelectedMime("");
    setSelectedTags([]);
    setSelectedIndex("");
  }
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
  );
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
  };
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
