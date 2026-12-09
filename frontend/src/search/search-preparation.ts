import type { Capabilities, Facets, Session } from "./types";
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
      term: string;
    };

export interface SearchPreparationInput {
  session: Session | null;
  capabilities: Capabilities | null;
  term: string;
  view: SearchView;
  filterOverride?: SearchFilters;
  filtersFor: (view: SearchView) => SearchFilters;
  facets: Facets | null | undefined;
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
  facets,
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
  const parsed = parseMimeQuery(term, facets);
  if (parsed.error) return { status: "unavailable", reason: parsed.error };
  const filters = filterOverride ?? filtersFor(view);
  if (parsed.active) {
    const resolvedFilters = { ...filters, mime_types: [...filters.mime_types] };
    const available =
      facets?.mime_types.map((option) => option.mime_type) ?? [];
    const includes = parsed.includes.flatMap((pattern) =>
      available.filter((mime) =>
        pattern.endsWith("/*")
          ? mime.startsWith(pattern.slice(0, -1))
          : mime === pattern,
      ),
    );
    const excludes = parsed.excludes.flatMap((pattern) =>
      available.filter((mime) =>
        pattern.endsWith("/*")
          ? mime.startsWith(pattern.slice(0, -1))
          : mime === pattern,
      ),
    );
    const selected = parsed.includes.length
      ? [...new Set(includes)]
      : resolvedFilters.mime_types.length
        ? resolvedFilters.mime_types
        : available;
    resolvedFilters.mime_types = selected.filter(
      (mime) =>
        !excludes.includes(mime) &&
        (!filters.mime_types.length || filters.mime_types.includes(mime)),
    );
    if (!resolvedFilters.mime_types.length) return { status: "excluded" };
    Object.assign(filters, resolvedFilters);
  }
  if (filters.mime_types_match_none) return { status: "excluded" };
  if (!parsed.text && !filters.mime_types.length) return { status: "excluded" };
  return { status: "ready", csrf, capabilities, filters, term: parsed.text };
}

function parseMimeQuery(term: string, facets: Facets | null | undefined) {
  const includes: string[] = [];
  const excludes: string[] = [];
  const text: string[] = [];
  let quoted = false;
  let token = "";
  let tokenWasQuoted = false;
  const tokens: { value: string; quoted: boolean }[] = [];
  for (const char of term) {
    if (char === '"') {
      quoted = !quoted;
      tokenWasQuoted = true;
      continue;
    }
    if (/\s/.test(char) && !quoted) {
      if (token) tokens.push({ value: token, quoted: tokenWasQuoted });
      token = "";
      tokenWasQuoted = false;
    } else token += char;
  }
  if (token) tokens.push({ value: token, quoted: tokenWasQuoted });
  let active = false;
  for (const item of tokens) {
    const match = !item.quoted && item.value.match(/^(-?)mime:(.+)$/i);
    if (!match) {
      text.push(item.value);
      continue;
    }
    active = true;
    const values = match[2].split(",").map((value) => value.toLowerCase());
    if (
      values.some(
        (value) =>
          !/^[a-z0-9!#$&^_.+-]+\/(?:[a-z0-9!#$&^_.+-]+|\*)$/.test(value),
      )
    )
      return {
        active,
        includes,
        excludes,
        text: text.join(" "),
        error: "Use MIME filters like mime:application/pdf or mime:image/*.",
      };
    (match[1] ? excludes : includes).push(...values);
  }
  if (active && !facets)
    return {
      active,
      includes,
      excludes,
      text: text.join(" "),
      error: "MIME filters are still loading.",
    };
  return { active, includes, excludes, text: text.join(" "), error: "" };
}
