import { useState } from "react";
import { SearchResults } from "./SearchResults";
import type { SearchItem } from "./types";
import type { useSelection, useTrashActions } from "./useFileActions";
import type { SearchView, useSearchController } from "./useSearchController";

type NavigationMode = "pages" | "infinite";
type SearchState = ReturnType<typeof useSearchController>;
type SelectionState = ReturnType<typeof useSelection>;
type TrashState = ReturnType<typeof useTrashActions>;

interface SearchResultsSectionProps {
  items: SearchItem[];
  search: SearchState;
  selection: SelectionState;
  trash: TrashState;
  view: SearchView;
  query: string;
  tagged: boolean;
  privacyTagCount: number;
  onPreview: (item: SearchItem) => void;
  onPrepareTrash: () => void;
}

const NAVIGATION_STORAGE_KEY = "search-navigation";

function initialNavigationMode(): NavigationMode {
  return localStorage.getItem(NAVIGATION_STORAGE_KEY) === "infinite"
    ? "infinite"
    : "pages";
}

/**
 * Renders the results panel and owns its paging controls: navigation mode,
 * page size and page jumps all funnel through the controller's performSearch.
 */
export function SearchResultsSection({
  items,
  search,
  selection,
  trash,
  view,
  query,
  tagged,
  privacyTagCount,
  onPreview,
  onPrepareTrash,
}: SearchResultsSectionProps) {
  const [mode, setMode] = useState<NavigationMode>(initialNavigationMode);

  const runSearch = (targetPage: number, pageSize?: number, append = false) => {
    void search.performSearch(
      query,
      view,
      append ? search.cursor : null,
      append,
      undefined,
      search.selectedSort,
      targetPage,
      pageSize,
    );
  };

  return (
    <SearchResults
      items={items}
      selectedItems={selection.selectedItems}
      view={view}
      sort={search.selectedSort}
      total={search.total}
      tagged={tagged}
      loading={search.loading}
      error={search.error}
      warnings={search.warnings}
      query={query}
      privacyTagCount={privacyTagCount}
      selectedTags={search.selectedTags}
      trashEnabled={search.capabilities?.features.trash ?? false}
      trashBusy={trash.trashBusy}
      cursor={search.cursor}
      page={search.page}
      pageSize={search.pageSize}
      mode={mode}
      onMode={(value) => {
        setMode(value);
        localStorage.setItem(NAVIGATION_STORAGE_KEY, value);
        search.launchSearch(view);
      }}
      onPageSize={(size) => {
        search.setPageSize(size);
        runSearch(1, size);
      }}
      onPage={(page) => runSearch(page)}
      onPreview={onPreview}
      onToggle={selection.toggleSelection}
      onSelectPage={selection.selectCurrentPage}
      onClearSelection={selection.clearSelection}
      onPrepareTrash={onPrepareTrash}
      onSort={(value) => search.launchSearch(view, value)}
      onMore={() => runSearch(search.page + 1, undefined, true)}
    />
  );
}
