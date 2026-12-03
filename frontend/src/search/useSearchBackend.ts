import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { loadClipTextEncoder } from "./clip-inference";
import { parseClipTokenizer } from "./clip-tokenizer";
import type { SearchPageWindow } from "./search-page";
import { fetchSearchPageWindow } from "./search-page";
import { prepareSearch } from "./search-preparation";
import { isVisualSearchMode } from "./search-url";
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

export interface SearchRequestsOptions {
  session: Session | null;
  capabilities: Capabilities | null;
  filtersFor: (view: SearchView) => SearchFilters;
  resetSelectionAnchor: () => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
}

export function useSearchRequests({
  session,
  capabilities,
  filtersFor,
  resetSelectionAnchor,
  setItems,
}: SearchRequestsOptions) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const cursorsRef = useRef<(string | null)[]>([null]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestVersionRef = useRef(0);
  const clipEncoderRef = useRef<SearchTextEncoder | null>(null);

  useEffect(
    () => () => {
      requestVersionRef.current += 1;
      controllerRef.current?.abort();
    },
    [],
  );

  /** Invalidates in-flight responses and releases the active request. */
  const cancelPendingRequest = useCallback(() => {
    requestVersionRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setLoading(false);
  }, []);

  /** Resets every result facet when filters cannot match anything. */
  const clearExcludedResults = useCallback(() => {
    setItems([]);
    resetSelectionAnchor();
    setWarnings([]);
    setTotal(0);
    setCursor(null);
    setPage(1);
    cursorsRef.current = [null];
    setError(null);
    setLoading(false);
  }, [resetSelectionAnchor, setItems]);

  const performSearch = useCallback(
    async (
      term: string,
      view: SearchView,
      cursorValue: string | null = null,
      append = false,
      filterOverride?: SearchFilters,
      sort: SearchSort = "relevance",
      targetPage = 1,
      requestedPageSize = pageSize,
    ) => {
      const prepared = prepareSearch({
        session,
        capabilities,
        term,
        view,
        filterOverride,
        filtersFor,
      });
      if (prepared.status === "skip") return;
      if (prepared.status !== "ready") {
        cancelPendingRequest();
        if (prepared.status === "unavailable") {
          setError(prepared.reason);
          if (!append) setItems([]);
        } else if (prepared.status === "excluded") {
          clearExcludedResults();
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
        const { result, page: reachedPage } = await executeSearchPage({
          csrf: prepared.csrf,
          capabilities: prepared.capabilities,
          term,
          view,
          filters: prepared.filters,
          sort,
          targetPage,
          pageSize: requestedPageSize,
          startCursor: cursorValue,
          append,
          cursorsRef,
          encoderRef: clipEncoderRef,
          signal: controller.signal,
        });
        if (requestVersion !== requestVersionRef.current) return;
        applySearchPageData(result, reachedPage, append, {
          setPage,
          setItems,
          setWarnings,
          setTotal,
          setCursor,
          resetSelectionAnchor,
        });
      } catch (reason) {
        if (isAbort(reason) || requestVersion !== requestVersionRef.current) {
          return;
        }
        setError(toErrorMessage(reason, "Search failed."));
        if (!append) setItems([]);
      } finally {
        if (requestVersion === requestVersionRef.current) setLoading(false);
      }
    },
    [
      cancelPendingRequest,
      capabilities,
      clearExcludedResults,
      filtersFor,
      pageSize,
      resetSelectionAnchor,
      session,
      setItems,
    ],
  );

  return {
    warnings,
    setWarnings,
    total,
    cursor,
    page,
    pageSize,
    setPageSize,
    loading,
    error,
    setError,
    performSearch,
  };
}

type SearchTextEncoder = (text: string) => Promise<number[]>;

export interface VisualEmbeddingInput {
  csrf: string;
  capabilities: Capabilities;
  encoderRef: MutableRefObject<SearchTextEncoder | null>;
  term: string;
}

/**
 * Loads the local CLIP assets once and embeds the query for visual search.
 * Any missing capability is reported as a user-facing configuration error.
 */
export async function resolveVisualEmbedding({
  csrf,
  capabilities,
  encoderRef,
  term,
}: VisualEmbeddingInput): Promise<{
  model_id: number;
  embedding: number[];
}> {
  if (!capabilities.features.visual_search) {
    throw new Error(
      "Configure the local CLIP model and tokenizer to use Visual search.",
    );
  }
  if (!encoderRef.current) {
    const assets = await api.clipAssets(csrf);
    encoderRef.current = await loadClipTextEncoder(
      assets.model,
      parseClipTokenizer(assets.tokenizer),
    );
  }
  const model = capabilities.models.find(
    (item) => item.size === 512 && item.text_encoder_registered,
  );
  if (!model) {
    throw new Error("No compatible CLIP model is registered in sist2.");
  }
  return { model_id: model.id, embedding: await encoderRef.current(term) };
}

function shouldUseVisualSearch(view: SearchView): boolean {
  return view === "images" && isVisualSearchMode();
}

export interface SearchExecutionInput {
  csrf: string;
  capabilities: Capabilities;
  term: string;
  view: SearchView;
  filters: SearchFilters;
  sort: SearchSort;
  targetPage: number;
  pageSize: number;
  startCursor: string | null;
  append: boolean;
  cursorsRef: MutableRefObject<(string | null)[]>;
  encoderRef: MutableRefObject<SearchTextEncoder | null>;
  signal: AbortSignal;
}

/**
 * Resolves the visual embedding when needed, then walks the cursor chain to
 * the requested page. A new first page discards the previous cursor cache.
 */
export async function executeSearchPage({
  csrf,
  capabilities,
  term,
  view,
  filters,
  sort,
  targetPage,
  pageSize,
  startCursor,
  append,
  cursorsRef,
  encoderRef,
  signal,
}: SearchExecutionInput): Promise<SearchPageWindow> {
  const visual = shouldUseVisualSearch(view)
    ? await resolveVisualEmbedding({ csrf, capabilities, encoderRef, term })
    : undefined;
  if (targetPage === 1 && !append) cursorsRef.current = [null];
  return fetchSearchPageWindow({
    fetchPage: (cursor) =>
      api.search(csrf, term, filters, cursor, sort, visual, signal, pageSize),
    cursors: cursorsRef.current,
    targetPage,
    startCursor,
  });
}

interface SearchPageSetters {
  setPage: (page: number) => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  setWarnings: (warnings: string[]) => void;
  setTotal: Dispatch<SetStateAction<number | null>>;
  setCursor: (cursor: string | null) => void;
  resetSelectionAnchor: () => void;
}

export function applySearchPageData(
  result: SearchResponse,
  reachedPage: number,
  append: boolean,
  setters: SearchPageSetters,
): void {
  setters.setPage(reachedPage);
  applySearchResponse(
    result,
    append,
    setters.setItems,
    setters.resetSelectionAnchor,
  );
  setters.setWarnings(result.warnings);
  setters.setTotal((previous) => (append ? previous : result.total));
  setters.setCursor(result.next_cursor);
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
