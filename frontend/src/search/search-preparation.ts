import type { Capabilities, Session } from "./types";
import type { SearchView } from "./useSearchController";
import type { SearchFilters } from "./useSearchNavigation";

export type SearchPreparation =
  | { status: "skip" }
  | { status: "cancel" }
  | { status: "unavailable"; reason: string }
  | { status: "excluded" }
  | {
      status: "ready";
      csrf: string;
      capabilities: Capabilities;
      filters: SearchFilters;
    };

export interface SearchPreparationInput {
  session: Session | null;
  capabilities: Capabilities | null;
  term: string;
  view: SearchView;
  filterOverride?: SearchFilters;
  filtersFor: (view: SearchView) => SearchFilters;
}

/**
 * Decides what a search request should do before any state changes:
 * skip it, cancel an in-flight one, report an unavailable capability, clear
 * results excluded by filters, or run with resolved credentials and filters.
 */
export function prepareSearch({
  session,
  capabilities,
  term,
  view,
  filterOverride,
  filtersFor,
}: SearchPreparationInput): SearchPreparation {
  const csrf = session?.csrf_token;
  if (!csrf || !term.trim()) return { status: "skip" };
  if (!capabilities?.features.lexical_search) {
    if (!capabilities) return { status: "cancel" };
    return {
      status: "unavailable",
      reason: capabilities.features.reason ?? "Lexical search is unavailable.",
    };
  }
  const filters = filterOverride ?? filtersFor(view);
  if (filters.mime_types_match_none) return { status: "excluded" };
  return { status: "ready", csrf, capabilities, filters };
}
