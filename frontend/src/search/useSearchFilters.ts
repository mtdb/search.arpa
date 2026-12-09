import { useCallback, useState } from "react";
import {
  mimeTypesForView,
  mimeTypesMatchNoResults,
} from "./search-filter-utils";
import type { SearchUrlState } from "./search-url";
import {
  dateEndEpoch,
  dateStartEpoch,
  parseNonNegativeInteger,
} from "./search-url";
import type { Facets } from "./types";
import type { SearchView } from "./useSearchController";
import type { SearchFilters, SearchSort } from "./useSearchNavigation";

export function useSearchFilters(
  facets: Facets | null,
  initial: SearchUrlState,
) {
  const [selectedIndex, setSelectedIndex] = useState(initial.index);
  const [selectedMime, setSelectedMime] = useState(initial.mime);
  const [selectedMimeMode, setSelectedMimeMode] = useState(initial.mimeMode);
  const [selectedTags, setSelectedTags] = useState<string[]>(initial.tags);
  const [selectedSort, setSelectedSort] = useState<SearchSort>(initial.sort);
  const [selectedPath, setSelectedPath] = useState(initial.path);
  const [selectedSizeMin, setSelectedSizeMin] = useState(initial.sizeMin);
  const [selectedSizeMax, setSelectedSizeMax] = useState(initial.sizeMax);
  const [selectedDateMin, setSelectedDateMin] = useState(initial.dateMin);
  const [selectedDateMax, setSelectedDateMax] = useState(initial.dateMax);

  const filtersFor = useCallback(
    (
      view: SearchView,
      mimeOverride = selectedMime,
      mimeModeOverride = selectedMimeMode,
      tagOverride = selectedTags,
      indexOverride = selectedIndex,
    ): SearchFilters => {
      const piiTags = tagOverride.filter((tag) => tag.startsWith("pii."));
      const hasPiiTags = (facets?.tags ?? []).some((option) =>
        option.tag.startsWith("pii."),
      );
      const mimeTypes = (facets?.mime_types ?? []).map(
        (option) => option.mime_type,
      );
      return {
        index_ids: indexOverride ? [Number(indexOverride)] : [],
        mime_types: mimeTypesForView(
          mimeTypes,
          view,
          mimeOverride,
          mimeModeOverride,
        ),
        ...(mimeTypesMatchNoResults(
          mimeTypes,
          view,
          mimeOverride,
          mimeModeOverride,
        )
          ? { mime_types_match_none: true }
          : {}),
        tags:
          view === "privacy"
            ? piiTags.length > 0
              ? piiTags
              : hasPiiTags
                ? ["pii"]
                : []
            : tagOverride,
        paths: selectedPath ? [selectedPath] : [],
        size_min:
          view === "large-files"
            ? Math.max(
                parseNonNegativeInteger(selectedSizeMin) ?? 0,
                100_000_000,
              )
            : parseNonNegativeInteger(selectedSizeMin),
        size_max: parseNonNegativeInteger(selectedSizeMax),
        date_min: dateStartEpoch(selectedDateMin),
        date_max: dateEndEpoch(selectedDateMax),
      };
    },
    [
      facets,
      selectedDateMax,
      selectedDateMin,
      selectedIndex,
      selectedMime,
      selectedMimeMode,
      selectedPath,
      selectedSizeMax,
      selectedSizeMin,
      selectedTags,
    ],
  );

  return {
    selectedIndex,
    setSelectedIndex,
    selectedMime,
    setSelectedMime,
    selectedMimeMode,
    setSelectedMimeMode,
    selectedTags,
    setSelectedTags,
    selectedSort,
    setSelectedSort,
    selectedPath,
    setSelectedPath,
    selectedSizeMin,
    setSelectedSizeMin,
    selectedSizeMax,
    setSelectedSizeMax,
    selectedDateMin,
    setSelectedDateMin,
    selectedDateMax,
    setSelectedDateMax,
    filtersFor,
  };
}
