import type { SearchResponse } from "./types";

export type SearchPageFetcher = (
  cursor: string | null,
) => Promise<SearchResponse>;

export interface SearchPageWindowInput {
  fetchPage: SearchPageFetcher;
  /** Cursor cache indexed by the page that follows it; mutated in place. */
  cursors: (string | null)[];
  targetPage: number;
  startCursor: string | null;
}

export interface SearchPageWindow {
  result: SearchResponse;
  page: number;
}

/**
 * Fetches the requested page by walking the cursor chain from the nearest
 * cached cursor. Cursors discovered along the way are cached so later page
 * jumps can resume without starting over.
 */
export async function fetchSearchPageWindow({
  fetchPage,
  cursors,
  targetPage,
  startCursor,
}: SearchPageWindowInput): Promise<SearchPageWindow> {
  let cursor =
    targetPage === 1 ? startCursor : (cursors[targetPage - 1] ?? null);
  let page = targetPage === 1 ? 1 : Math.max(1, cursors.length);
  let result = await fetchPage(cursor);
  rememberCursor(cursors, page, result);

  while (page < targetPage && result.next_cursor) {
    cursor = result.next_cursor;
    page += 1;
    result = await fetchPage(cursor);
    rememberCursor(cursors, page, result);
  }
  return { result, page };
}

function rememberCursor(
  cursors: (string | null)[],
  page: number,
  result: SearchResponse,
): void {
  if (result.next_cursor) cursors[page] = result.next_cursor;
}
