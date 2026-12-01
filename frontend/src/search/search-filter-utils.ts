import type { SearchView } from "./useSearchController";

export function mimeTypesForView(
  mimeTypes: string[],
  view: SearchView,
  selectedMime: string,
): string[] {
  if (selectedMime) return [selectedMime];
  if (view === "all" || view === "privacy") return [];
  return mimeTypes.filter((mime) =>
    view === "images" ? mime.startsWith("image/") : !mime.startsWith("image/"),
  );
}
