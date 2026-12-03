import type { Dispatch, SetStateAction } from "react";
import { useCallback, useRef, useState } from "react";
import { SearchControls } from "./SearchControls";
import { SearchOverlays } from "./SearchOverlays";
import { SearchResults } from "./SearchResults";
import { StatusPanel } from "./StatusPanel";
import type { SearchItem } from "./types";
import type { useSelection, useTrashActions } from "./useFileActions";
import type { useIndexMaintenance } from "./useIndexMaintenance";
import type { usePreview } from "./usePreview";
import type { useSearchController } from "./useSearchController";
import { useSearchShortcuts } from "./useSearchShortcuts";

type SearchState = ReturnType<typeof useSearchController>;
type SelectionState = ReturnType<typeof useSelection>;
type TrashState = ReturnType<typeof useTrashActions>;
type MaintenanceState = ReturnType<typeof useIndexMaintenance>;
type PreviewState = ReturnType<typeof usePreview>;

interface AuthenticatedAppProps {
  items: SearchItem[];
  search: SearchState;
  selection: SelectionState;
  trash: TrashState;
  maintenance: MaintenanceState;
  preview: PreviewState;
  showSettings: boolean;
  setShowSettings: Dispatch<SetStateAction<boolean>>;
  logout: () => Promise<void>;
}

export function AuthenticatedApp({
  items,
  search,
  selection,
  trash,
  maintenance,
  preview,
  showSettings,
  setShowSettings,
  logout,
}: AuthenticatedAppProps) {
  const [mode, setMode] = useState<"pages" | "infinite">(() =>
    localStorage.getItem("search-navigation") === "infinite"
      ? "infinite"
      : "pages",
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayReturnFocusRef = useRef<HTMLElement | null>(null);
  const setInputRef = useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (node && window.location.pathname !== "/search") {
      node.focus({ preventScroll: true });
    }
  }, []);
  const { query, setQuery, view, capabilities, facets, indexStatus } = search;
  useSearchShortcuts({
    inputRef,
    preview: preview.preview,
    setPreview: preview.setPreview,
    setQuery,
  });
  const currentFilters = search.filtersFor(view);
  const privacyTagCount = (facets?.tags ?? []).filter((tag) =>
    tag.tag.startsWith("pii."),
  ).length;
  const openPreview = (item: SearchItem) => {
    overlayReturnFocusRef.current = activeElement();
    void preview.open(item);
  };
  const prepareTrash = () => {
    overlayReturnFocusRef.current = activeElement();
    void trash.prepareTrash();
  };
  const isHome = window.location.pathname !== "/search";
  const visibleTrashNotice = selection.selectionNotice ?? trash.trashNotice;

  return (
    <div className={isHome ? "app app-home" : "app app-results"}>
      <header className="top-links">
        {!isHome && (
          <a className="small-wordmark" href="/">
            search<span>.arpa</span>
          </a>
        )}
        <button
          className="quiet-button"
          onClick={() => setShowSettings((value) => !value)}
          type="button"
        >
          Status
        </button>
        <button className="quiet-button" onClick={logout} type="button">
          Sign out
        </button>
      </header>

      {showSettings && (
        <StatusPanel
          capabilities={capabilities}
          indexStatus={indexStatus}
          error={search.error}
          reconcileBusy={maintenance.reconcileBusy}
          reconcileNotice={maintenance.reconcileNotice}
          refreshBusy={maintenance.refreshBusy}
          refreshNotice={maintenance.refreshNotice}
          onReconcile={() => void maintenance.reconcile()}
          onRefresh={() => void maintenance.refresh()}
        />
      )}

      <main className="main-content">
        <SearchControls
          isHome={isHome}
          query={query}
          view={view}
          capabilities={capabilities}
          facets={facets}
          showFilters={search.showFilters}
          selectedIndex={search.selectedIndex}
          selectedMime={search.selectedMime}
          selectedMimeMode={search.selectedMimeMode}
          selectedTags={search.selectedTags}
          selectedPath={search.selectedPath}
          selectedSizeMin={search.selectedSizeMin}
          selectedSizeMax={search.selectedSizeMax}
          selectedDateMin={search.selectedDateMin}
          selectedDateMax={search.selectedDateMax}
          inputRef={setInputRef}
          onQueryChange={setQuery}
          onSubmit={(event) => {
            event.preventDefault();
            search.launchSearch(view);
          }}
          onLaunchSearch={search.launchSearch}
          onToggleFilters={() => search.setShowFilters((value) => !value)}
          onSelectedIndex={(value) => {
            search.setSelectedIndex(value);
            selection.clearSelection();
          }}
          onSelectedMime={(value) => {
            search.setSelectedMime(value);
            selection.clearSelection();
          }}
          onSelectedMimeMode={(value) => {
            search.setSelectedMimeMode(value);
            selection.clearSelection();
          }}
          onSelectedTags={(value) => {
            search.setSelectedTags(value);
            selection.clearSelection();
          }}
          onSelectedPath={(value) => {
            search.setSelectedPath(value);
            selection.clearSelection();
          }}
          onSelectedSizeMin={(value) => {
            search.setSelectedSizeMin(value);
            selection.clearSelection();
          }}
          onSelectedSizeMax={(value) => {
            search.setSelectedSizeMax(value);
            selection.clearSelection();
          }}
          onSelectedDateMin={(value) => {
            search.setSelectedDateMin(value);
            selection.clearSelection();
          }}
          onSelectedDateMax={(value) => {
            search.setSelectedDateMax(value);
            selection.clearSelection();
          }}
          onClearFilters={() => {
            search.setSelectedIndex("");
            search.setSelectedMime([]);
            search.setSelectedMimeMode("include");
            search.setSelectedTags([]);
            search.setSelectedPath("");
            search.setSelectedSizeMin("");
            search.setSelectedSizeMax("");
            search.setSelectedDateMin("");
            search.setSelectedDateMax("");
            selection.clearSelection();
          }}
          onApplyFilters={() => {
            selection.clearSelection();
            search.launchSearch(view);
          }}
        />
        {!isHome && (
          <SearchResults
            items={items}
            selectedItems={selection.selectedItems}
            view={view}
            sort={search.selectedSort}
            total={search.total}
            tagged={currentFilters.tags.length > 0}
            loading={search.loading}
            error={search.error}
            warnings={search.warnings}
            query={query}
            privacyTagCount={privacyTagCount}
            selectedTags={search.selectedTags}
            trashEnabled={capabilities?.features.trash ?? false}
            trashBusy={trash.trashBusy}
            cursor={search.cursor}
            page={search.page}
            pageSize={search.pageSize}
            mode={mode}
            onMode={(value) => {
              setMode(value);
              localStorage.setItem("search-navigation", value);
              search.launchSearch(view);
            }}
            onPageSize={(size) => {
              search.setPageSize(size);
              void search.performSearch(
                query,
                view,
                null,
                false,
                undefined,
                search.selectedSort,
                1,
                size,
              );
            }}
            onPage={(number) => {
              void search.performSearch(
                query,
                view,
                null,
                false,
                undefined,
                search.selectedSort,
                number,
              );
            }}
            onPreview={openPreview}
            onToggle={selection.toggleSelection}
            onSelectPage={selection.selectCurrentPage}
            onClearSelection={selection.clearSelection}
            onPrepareTrash={prepareTrash}
            onSort={(value) => search.launchSearch(view, value)}
            onMore={() =>
              void search.performSearch(
                query,
                view,
                search.cursor,
                true,
                undefined,
                search.selectedSort,
                search.page + 1,
              )
            }
          />
        )}
        {isHome && <p className="quiet tagline">Private. Local. Yours.</p>}
      </main>

      <footer>
        Powered by sist2 <span aria-hidden="true">·</span> Local only
      </footer>

      <SearchOverlays
        returnFocusTarget={overlayReturnFocusRef.current}
        fallbackFocusTarget={inputRef.current}
        preview={preview.preview}
        trashReview={trash.trashReview}
        trashOperation={trash.trashOperation}
        busy={trash.trashBusy}
        previewLoading={preview.loading}
        previewError={preview.error}
        trashNotice={visibleTrashNotice}
        onClosePreview={() => preview.setPreview(null)}
        onCloseTrash={trash.closeTrashReview}
        onConfirmTrash={() => void trash.confirmTrash()}
        onDismissPreviewError={() => preview.setError(null)}
        onDismissTrashNotice={() => {
          trash.setTrashNotice(null);
          selection.setSelectionNotice(null);
        }}
      />
    </div>
  );
}

function activeElement(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}
