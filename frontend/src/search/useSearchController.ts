import type { Dispatch, SetStateAction } from "react";
import { useCallback, useRef, useState } from "react";
import type { SearchItem, Session } from "./types";
import { useSearchConnection, useSearchRequests } from "./useSearchBackend";
import type { SearchFilters, SearchSort } from "./useSearchNavigation";
import { readSearchUrl, useSearchNavigation } from "./useSearchNavigation";

export type SearchView = "all" | "documents" | "images" | "privacy";

interface SearchControllerOptions {
  session: Session | null;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  clearSelection: () => void;
  resetSelectionAnchor: () => void;
}

export function useSearchController({
  session,
  setItems,
  clearSelection,
  resetSelectionAnchor,
}: SearchControllerOptions) {
  const initial = useRef(readSearchUrl()).current;
  const [query, setQuery] = useState(initial.query);
  const [view, setView] = useState<SearchView>(initial.view);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(initial.index);
  const [selectedMime, setSelectedMime] = useState(initial.mime);
  const [selectedTags, setSelectedTags] = useState<string[]>(initial.tags);
  const [selectedSort, setSelectedSort] = useState<SearchSort>(initial.sort);
  const connection = useSearchConnection(session);
  const filtersFor = useCallback(
    (
      targetView: SearchView,
      mimeOverride = selectedMime,
      tagOverride = selectedTags,
      indexOverride = selectedIndex,
    ): SearchFilters => {
      const mimeTypes = (connection.facets?.mime_types ?? [])
        .map((option) => option.mime_type)
        .filter((mime) => matchesView(mime, targetView));
      if (mimeOverride) mimeTypes.splice(0, mimeTypes.length, mimeOverride);
      return {
        index_ids: indexOverride ? [Number(indexOverride)] : [],
        mime_types: mimeTypes,
        tags:
          targetView === "privacy"
            ? tagOverride.filter((tag) => tag.startsWith("pii."))
            : tagOverride,
      };
    },
    [connection.facets, selectedIndex, selectedMime, selectedTags],
  );
  const requests = useSearchRequests({
    session,
    capabilities: connection.capabilities,
    filtersFor,
    resetSelectionAnchor,
    setItems,
  });
  const launchSearch = useSearchNavigation({
    session,
    capabilities: connection.capabilities,
    query,
    setQuery,
    view,
    setView,
    facets: connection.facets,
    performSearch: requests.performSearch,
    clearSelection,
    setItems,
    setWarnings: requests.setWarnings,
    filtersFor,
    selectedIndex,
    selectedMime,
    selectedTags,
    selectedSort,
    setSelectedIndex,
    setSelectedMime,
    setSelectedTags,
    setSelectedSort,
  });

  return {
    query,
    setQuery,
    view,
    capabilities: connection.capabilities,
    setCapabilities: connection.setCapabilities,
    facets: connection.facets,
    setFacets: connection.setFacets,
    indexStatus: connection.indexStatus,
    setIndexStatus: connection.setIndexStatus,
    reloadIndexStatus: connection.reloadIndexStatus,
    warnings: requests.warnings,
    setWarnings: requests.setWarnings,
    total: requests.total,
    cursor: requests.cursor,
    loading: requests.loading,
    error: requests.error ?? connection.error,
    setError: requests.setError,
    showFilters,
    setShowFilters,
    selectedIndex,
    setSelectedIndex,
    selectedMime,
    setSelectedMime,
    selectedTags,
    setSelectedTags,
    selectedSort,
    setSelectedSort,
    filtersFor,
    performSearch: requests.performSearch,
    launchSearch,
  };
}

function matchesView(mime: string, view: SearchView): boolean {
  if (view === "images") return mime.startsWith("image/");
  if (view === "documents") return !mime.startsWith("image/");
  return true;
}
