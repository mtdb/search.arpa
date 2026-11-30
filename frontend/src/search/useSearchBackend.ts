import type { Dispatch, SetStateAction } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type {
  Capabilities,
  Facets,
  IndexStatus,
  SearchItem,
  SearchResponse,
  Session,
} from "./types";
import type { SearchView } from "./useSearchController";
import type { SearchFilters, SearchSort } from "./useSearchNavigation";

export function useSearchConnection(session: Session | null) {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.authenticated || !session.csrf_token) return;
    let active = true;
    api
      .loadSearchContext(session.csrf_token)
      .then(([caps, facetData, status]) => {
        if (!active) return;
        setCapabilities(caps);
        setFacets(facetData);
        setIndexStatus(status);
      })
      .catch((reason: unknown) => {
        if (active) setError(toErrorMessage(reason, "Could not reach sist2."));
      });
    return () => {
      active = false;
    };
  }, [session]);

  const reloadIndexStatus = useCallback(async () => {
    const csrf = session?.csrf_token;
    if (!csrf) return;
    try {
      setIndexStatus(await api.indexStatus(csrf));
    } catch {
      // Hide stale counts when the status endpoint is temporarily unavailable.
      setIndexStatus(null);
    }
  }, [session]);

  return {
    capabilities,
    setCapabilities,
    facets,
    setFacets,
    indexStatus,
    setIndexStatus,
    reloadIndexStatus,
    error,
    setError,
  };
}

export function useSearchRequests({
  session,
  capabilities,
  filtersFor,
  resetSelectionAnchor,
  setItems,
}: {
  session: Session | null;
  capabilities: Capabilities | null;
  filtersFor: (view: SearchView) => SearchFilters;
  resetSelectionAnchor: () => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
}) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestVersionRef = useRef(0);

  useEffect(
    () => () => {
      requestVersionRef.current += 1;
      controllerRef.current?.abort();
    },
    [],
  );

  const performSearch = useCallback(
    async (
      term: string,
      view: SearchView,
      cursorValue: string | null = null,
      append = false,
      filterOverride?: SearchFilters,
      sort: SearchSort = "relevance",
    ) => {
      const csrf = session?.csrf_token;
      if (!csrf || !term.trim()) return;
      if (!capabilities?.features.lexical_search) {
        requestVersionRef.current += 1;
        controllerRef.current?.abort();
        controllerRef.current = null;
        setLoading(false);
        if (capabilities) {
          setError(
            capabilities.features.reason ?? "Lexical search is unavailable.",
          );
          if (!append) setItems([]);
        }
        return;
      }
      const requestVersion = ++requestVersionRef.current;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const result = await api.search(
          csrf,
          term,
          filterOverride ?? filtersFor(view),
          cursorValue,
          sort,
          controller.signal,
        );
        if (requestVersion !== requestVersionRef.current) return;
        applySearchResponse(result, append, setItems, resetSelectionAnchor);
        setWarnings(result.warnings);
        setTotal((previous) => (append ? previous : result.total));
        setCursor(result.next_cursor);
      } catch (reason) {
        if (isAbort(reason) || requestVersion !== requestVersionRef.current)
          return;
        setError(toErrorMessage(reason, "Search failed."));
        if (!append) setItems([]);
      } finally {
        if (requestVersion === requestVersionRef.current) setLoading(false);
      }
    },
    [capabilities, filtersFor, resetSelectionAnchor, session, setItems],
  );

  return {
    warnings,
    setWarnings,
    total,
    cursor,
    loading,
    error,
    setError,
    performSearch,
  };
}

function applySearchResponse(
  result: SearchResponse,
  append: boolean,
  setItems: Dispatch<SetStateAction<SearchItem[]>>,
  resetSelectionAnchor: () => void,
) {
  setItems((previous) =>
    append ? [...previous, ...result.items] : result.items,
  );
  if (!append) resetSelectionAnchor();
}

function isAbort(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === "AbortError";
}

function toErrorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
