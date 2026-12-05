import { SearchResults } from "./SearchResults";
import { navigateToPage } from "./search-page-navigation";
import type { NavigationMode } from "./search-preferences";
import type { SearchItem } from "./types";
import type { useSelection, useTrashActions } from "./useFileActions";
import type { SearchView, useSearchController } from "./useSearchController";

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
  navigationMode: NavigationMode;
  showTrashControls: boolean;
  onPreview: (item: SearchItem) => void;
  onPrepareTrash: () => void;
}

/** Renders result paging controls through the controller's search request. */
export function SearchResultsSection({
  items,
  search,
  selection,
  trash,
  view,
  query,
  tagged,
  privacyTagCount,
  navigationMode,
  showTrashControls,
  onPreview,
  onPrepareTrash,
}: SearchResultsSectionProps) {
  const runSearch = (targetPage: number, append = false) => {
    void search.performSearch(
      query,
      view,
      append ? search.cursor : null,
      append,
      undefined,
      search.selectedSort,
      targetPage,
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
      trashEnabled={
        showTrashControls && (search.capabilities?.features.trash ?? false)
      }
      trashBusy={trash.trashBusy}
      cursor={search.cursor}
      page={search.page}
      pageSize={search.pageSize}
      mode={navigationMode}
      onPage={(page) => navigateToPage(page, runSearch)}
      onPreview={onPreview}
      onToggle={selection.toggleSelection}
      onSelectPage={selection.selectCurrentPage}
      onClearSelection={selection.clearSelection}
      onPrepareTrash={onPrepareTrash}
      onSort={(value) => search.launchSearch(view, value)}
      onMore={() => runSearch(search.page + 1, true)}
    />
  );
}
