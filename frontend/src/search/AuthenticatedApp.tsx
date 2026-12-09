import type { Dispatch, RefObject, SetStateAction } from "react";
import { useCallback, useRef, useState } from "react";
import { SearchControls } from "./SearchControls";
import { SearchOverlays } from "./SearchOverlays";
import { SearchResultsSection } from "./SearchResultsSection";
import { SearchSettingsDialog } from "./SearchSettingsDialog";
import { StatusPanel } from "./StatusPanel";
import { createFilterHandlers } from "./search-filter-handlers";
import type { SearchPreferences } from "./search-preferences";
import {
  readSearchPreferences,
  writeSearchPreferences,
} from "./search-preferences";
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
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayReturnFocusRef = useRef<HTMLElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const [preferences, setPreferences] = useState(readSearchPreferences);
  const [showPreferences, setShowPreferences] = useState(false);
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

  const clearSelection = selection.clearSelection;
  const filterHandlers = createFilterHandlers(search, clearSelection);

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
  const updatePreferences = (update: Partial<SearchPreferences>) => {
    const next = { ...preferences, ...update };
    setPreferences(next);
    writeSearchPreferences(next);
  };
  const changePageSize = (pageSize: number) => {
    updatePreferences({ pageSize });
    search.setPageSize(pageSize);
    if (query.trim() || view === "large-files") {
      void search.performSearch(
        query,
        view,
        null,
        false,
        undefined,
        search.selectedSort,
        1,
        pageSize,
      );
    }
  };

  return (
    <div className={isHome ? "app app-home" : "app app-results"}>
      <AppHeader
        isHome={isHome}
        settingsButtonRef={settingsButtonRef}
        onOpenSettings={() => {
          overlayReturnFocusRef.current = activeElement();
          setShowPreferences(true);
        }}
        onToggleStatus={() => setShowSettings((value) => !value)}
        onSignOut={logout}
      />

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
          {...filterHandlers}
          onApplyFilters={() => {
            clearSelection();
            search.launchSearch(view);
          }}
        />
        {!isHome && (
          <SearchResultsSection
            items={items}
            search={search}
            selection={selection}
            trash={trash}
            view={view}
            query={query}
            tagged={search.filtersFor(view).tags.length > 0}
            privacyTagCount={privacyTagCount}
            navigationMode={preferences.navigationMode}
            showTrashControls={preferences.showTrashControls}
            onPreview={openPreview}
            onPrepareTrash={prepareTrash}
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
      {showPreferences && (
        <SearchSettingsDialog
          returnFocusTarget={overlayReturnFocusRef.current}
          fallbackFocusTarget={settingsButtonRef.current}
          navigationMode={preferences.navigationMode}
          pageSize={search.pageSize}
          showTrashControls={preferences.showTrashControls}
          trashAvailable={capabilities ? capabilities.features.trash : null}
          capabilitiesError={search.capabilitiesError}
          onClose={() => setShowPreferences(false)}
          onNavigationMode={(navigationMode) => {
            updatePreferences({ navigationMode });
            if (query.trim() || view === "large-files")
              search.launchSearch(view);
          }}
          onPageSize={changePageSize}
          onShowTrashControls={(showTrashControls) => {
            updatePreferences({ showTrashControls });
            if (!showTrashControls) {
              selection.clearSelection();
              selection.setSelectionNotice(null);
            }
          }}
        />
      )}
    </div>
  );
}

interface AppHeaderProps {
  isHome: boolean;
  settingsButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenSettings: () => void;
  onToggleStatus: () => void;
  onSignOut: () => void;
}

function AppHeader({
  isHome,
  settingsButtonRef,
  onOpenSettings,
  onToggleStatus,
  onSignOut,
}: AppHeaderProps) {
  return (
    <header className="top-links">
      {!isHome && (
        <a className="small-wordmark" href="/">
          search<span>.arpa</span>
        </a>
      )}
      <button
        ref={settingsButtonRef}
        className="quiet-button"
        onClick={onOpenSettings}
        type="button"
      >
        Settings
      </button>
      <button className="quiet-button" onClick={onToggleStatus} type="button">
        Status
      </button>
      <button className="quiet-button" onClick={onSignOut} type="button">
        Sign out
      </button>
    </header>
  );
}

function activeElement(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}
