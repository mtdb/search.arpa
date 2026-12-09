import type { Dispatch, SetStateAction } from "react";
import { useRef, useState } from "react";
import { readSearchUrl } from "./search-url";
import type { SearchItem, Session } from "./types";
import { useSearchConnection, useSearchRequests } from "./useSearchBackend";
import { useSearchFilters } from "./useSearchFilters";
import { useSearchNavigation } from "./useSearchNavigation";

export type SearchView =
  | "all"
  | "documents"
  | "images"
  | "privacy"
  | "large-files";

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
  const connection = useSearchConnection(session);
  const filters = useSearchFilters(connection.facets, initial);
  const { filtersFor } = filters;
  const requests = useSearchRequests({
    session,
    capabilities: connection.capabilities,
    facets: connection.facets,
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
    ...filters,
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
    page: requests.page,
    pageSize: requests.pageSize,
    setPageSize: requests.setPageSize,
    loading: requests.loading,
    error: requests.error ?? connection.error,
    capabilitiesError: connection.error,
    setError: requests.setError,
    showFilters,
    setShowFilters,
    ...filters,
    performSearch: requests.performSearch,
    launchSearch,
  };
}
