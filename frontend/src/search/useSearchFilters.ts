import { useCallback, useState } from "react";
import type { Facets } from "./types";
import type { SearchView } from "./useSearchController";
import type {
  SearchFilters,
  SearchSort,
  SearchUrlState,
} from "./useSearchNavigation";
import {
  dateEndEpoch,
  dateStartEpoch,
  parseNonNegativeInteger,
} from "./useSearchNavigation";

export function useSearchFilters(
  facets: Facets | null,
  initial: SearchUrlState,
) {
  const [selectedIndex, setSelectedIndex] = useState(initial.index);
  const [selectedMime, setSelectedMime] = useState(initial.mime);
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
      tagOverride = selectedTags,
      indexOverride = selectedIndex,
    ): SearchFilters => {
      const mimeTypes = (facets?.mime_types ?? [])
        .map((option) => option.mime_type)
        .filter((mime) => matchesView(mime, view));
      if (mimeOverride) mimeTypes.splice(0, mimeTypes.length, mimeOverride);
      return {
        index_ids: indexOverride ? [Number(indexOverride)] : [],
        mime_types: mimeTypes,
        tags:
          view === "privacy"
            ? tagOverride.filter((tag) => tag.startsWith("pii."))
            : tagOverride,
        paths: selectedPath ? [selectedPath] : [],
        size_min: parseNonNegativeInteger(selectedSizeMin),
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

function matchesView(mime: string, view: SearchView): boolean {
  if (view === "images") return mime.startsWith("image/");
  if (view === "documents") return !mime.startsWith("image/");
  return true;
}
