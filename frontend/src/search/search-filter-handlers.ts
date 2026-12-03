export interface SearchFilterSetters {
  setSelectedIndex: (value: string) => void;
  setSelectedMime: (value: string[]) => void;
  setSelectedMimeMode: (value: "include" | "exclude") => void;
  setSelectedTags: (value: string[]) => void;
  setSelectedPath: (value: string) => void;
  setSelectedSizeMin: (value: string) => void;
  setSelectedSizeMax: (value: string) => void;
  setSelectedDateMin: (value: string) => void;
  setSelectedDateMax: (value: string) => void;
}

/**
 * Wraps a filter setter so changing a filter also clears the current
 * selection, which would otherwise reference results from the previous filter.
 */
export function withSelectionCleared<T>(
  setFilter: (value: T) => void,
  clearSelection: () => void,
): (value: T) => void {
  return (value) => {
    setFilter(value);
    clearSelection();
  };
}

/**
 * Builds the filter change handlers used by the search controls. Every change
 * clears the selection so it can never span two different filter sets.
 */
export function createFilterHandlers(
  setters: SearchFilterSetters,
  clearSelection: () => void,
) {
  return {
    onSelectedIndex: withSelectionCleared(
      setters.setSelectedIndex,
      clearSelection,
    ),
    onSelectedMime: withSelectionCleared(
      setters.setSelectedMime,
      clearSelection,
    ),
    onSelectedMimeMode: withSelectionCleared(
      setters.setSelectedMimeMode,
      clearSelection,
    ),
    onSelectedTags: withSelectionCleared(
      setters.setSelectedTags,
      clearSelection,
    ),
    onSelectedPath: withSelectionCleared(
      setters.setSelectedPath,
      clearSelection,
    ),
    onSelectedSizeMin: withSelectionCleared(
      setters.setSelectedSizeMin,
      clearSelection,
    ),
    onSelectedSizeMax: withSelectionCleared(
      setters.setSelectedSizeMax,
      clearSelection,
    ),
    onSelectedDateMin: withSelectionCleared(
      setters.setSelectedDateMin,
      clearSelection,
    ),
    onSelectedDateMax: withSelectionCleared(
      setters.setSelectedDateMax,
      clearSelection,
    ),
    onClearFilters: () => {
      setters.setSelectedIndex("");
      setters.setSelectedMime([]);
      setters.setSelectedMimeMode("include");
      setters.setSelectedTags([]);
      setters.setSelectedPath("");
      setters.setSelectedSizeMin("");
      setters.setSelectedSizeMax("");
      setters.setSelectedDateMin("");
      setters.setSelectedDateMax("");
      clearSelection();
    },
  };
}
