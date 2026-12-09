import type { SearchView } from "./useSearchController";

export function mimeTypesForView(
  mimeTypes: string[],
  view: SearchView,
  selectedMimes: string[],
  mimeMode: "include" | "exclude" = "include",
): string[] {
  const viewTypes =
    view === "all" || view === "privacy" || view === "large-files"
      ? mimeTypes
      : mimeTypes.filter((mime) =>
          view === "images"
            ? mime.startsWith("image/")
            : !mime.startsWith("image/"),
        );
  if (!selectedMimes.length)
    return view === "all" || view === "privacy" || view === "large-files"
      ? []
      : viewTypes;
  if (mimeMode === "exclude") {
    const allowed = viewTypes.filter((mime) => !selectedMimes.includes(mime));
    return allowed.length === 0 ? viewTypes : allowed;
  }
  return selectedMimes.filter((mime) => viewTypes.includes(mime));
}

export function mimeTypesMatchNoResults(
  mimeTypes: string[],
  view: SearchView,
  selectedMimes: string[],
  mimeMode: "include" | "exclude" = "include",
): boolean {
  if (mimeMode === "exclude" || selectedMimes.length === 0) return false;
  return mimeTypesForView(mimeTypes, view, selectedMimes).length === 0;
}
