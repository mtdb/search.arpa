export type NavigationMode = "pages" | "load-more";

export interface SearchPreferences {
  navigationMode: NavigationMode;
  pageSize: number;
  showTrashControls: boolean;
}

const PREFERENCES_STORAGE_KEY = "search-preferences";
const LEGACY_NAVIGATION_STORAGE_KEY = "search-navigation";
const PAGE_SIZES = [10, 25, 30, 50];

export const DEFAULT_SEARCH_PREFERENCES: SearchPreferences = {
  navigationMode: "pages",
  pageSize: 30,
  showTrashControls: true,
};

export function readSearchPreferences(): SearchPreferences {
  try {
    const stored = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      if (isSearchPreferences(parsed)) return parsed;
    }

    return {
      ...DEFAULT_SEARCH_PREFERENCES,
      navigationMode: readLegacyNavigationMode(),
    };
  } catch {
    // Ignore unavailable storage or malformed preference data and use defaults.
    return {
      ...DEFAULT_SEARCH_PREFERENCES,
      navigationMode: readLegacyNavigationMode(),
    };
  }
}

export function writeSearchPreferences(preferences: SearchPreferences): void {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Keep the in-memory preference usable when browser storage is unavailable.
  }
}

function readLegacyNavigationMode(): NavigationMode {
  try {
    return localStorage.getItem(LEGACY_NAVIGATION_STORAGE_KEY) === "infinite"
      ? "load-more"
      : "pages";
  } catch {
    return "pages";
  }
}

export interface TrashControlsState {
  checked: boolean;
  disabled: boolean;
  hint: string | null;
}

/** Resolves checkbox state and availability notice from server Trash support. */
export function resolveTrashControlsState(
  showTrashControls: boolean,
  trashAvailable: boolean | null,
  capabilitiesError: string | null = null,
): TrashControlsState {
  if (trashAvailable === true) {
    return { checked: showTrashControls, disabled: false, hint: null };
  }
  if (trashAvailable === false) {
    return {
      checked: false,
      disabled: true,
      hint: "Trash is disabled in the server configuration.",
    };
  }
  return {
    checked: false,
    disabled: true,
    hint: capabilitiesError
      ? "Trash availability could not be verified."
      : "Checking whether Trash is enabled on the server.",
  };
}

function isSearchPreferences(value: unknown): value is SearchPreferences {
  if (!value || typeof value !== "object") return false;
  const preferences = value as Partial<SearchPreferences>;
  return (
    (preferences.navigationMode === "pages" ||
      preferences.navigationMode === "load-more") &&
    PAGE_SIZES.includes(preferences.pageSize ?? -1) &&
    typeof preferences.showTrashControls === "boolean"
  );
}
