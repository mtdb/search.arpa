import assert from "node:assert/strict";
import test from "node:test";
import { fetchSearchPageWindow } from "../../src/search/search-page.ts";

function page(name, nextCursor) {
  return {
    items: [{ ref: name }],
    next_cursor: nextCursor,
    total: null,
    total_relation: "unknown",
    warnings: [],
  };
}

function recordingFetcher(pages) {
  const requested = [];
  return {
    requested,
    fetchPage: async (cursor) => {
      requested.push(cursor);
      const result = pages[cursor ?? "start"];
      assert.ok(result, `unexpected cursor ${cursor}`);
      return result;
    },
  };
}

test("fetches the first page and caches its next cursor", async () => {
  const { fetchPage, requested } = recordingFetcher({
    start: page("one", "c1"),
  });
  const cursors = [null];

  const { result, page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 1,
    startCursor: null,
  });

  assert.deepEqual(requested, [null]);
  assert.equal(reached, 1);
  assert.equal(result.items[0].ref, "one");
  assert.deepEqual(cursors, [null, "c1"]);
});

test("walks the cursor chain to the requested page", async () => {
  const { fetchPage, requested } = recordingFetcher({
    start: page("one", "c1"),
    c1: page("two", "c2"),
    c2: page("three", "c3"),
  });
  const cursors = [null];

  const { result, page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 3,
    startCursor: null,
  });

  assert.deepEqual(requested, [null, "c1", "c2"]);
  assert.equal(reached, 3);
  assert.equal(result.items[0].ref, "three");
  assert.deepEqual(cursors, [null, "c1", "c2", "c3"]);
});

test("resumes from a cached cursor instead of restarting", async () => {
  const { fetchPage, requested } = recordingFetcher({
    c2: page("three", "c3"),
  });
  const cursors = [null, "c1", "c2"];

  const { result, page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 3,
    startCursor: null,
  });

  assert.deepEqual(requested, ["c2"]);
  assert.equal(reached, 3);
  assert.equal(result.items[0].ref, "three");
  assert.deepEqual(cursors, [null, "c1", "c2", "c3"]);
});

test("stops at the last page when the cursor chain ends", async () => {
  const { fetchPage, requested } = recordingFetcher({
    start: page("one", null),
  });
  const cursors = [null];

  const { result, page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 4,
    startCursor: null,
  });

  assert.deepEqual(requested, [null]);
  assert.equal(reached, 1);
  assert.equal(result.items[0].ref, "one");
  assert.deepEqual(cursors, [null]);
});

test("honors an explicit start cursor for a new first page", async () => {
  const { fetchPage, requested } = recordingFetcher({
    c0: page("continued", "c1"),
  });
  const cursors = [null];

  const { result, page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 1,
    startCursor: "c0",
  });

  assert.deepEqual(requested, ["c0"]);
  assert.equal(reached, 1);
  assert.equal(result.items[0].ref, "continued");
  assert.deepEqual(cursors, [null, "c1"]);
});

test("reports the furthest page reached when the cache is ahead", async () => {
  const { fetchPage, requested } = recordingFetcher({
    c1: page("two", "c5"),
  });
  const cursors = [null, "c1", "c2", "c3", "c4"];

  const { page: reached } = await fetchSearchPageWindow({
    fetchPage,
    cursors,
    targetPage: 2,
    startCursor: null,
  });

  assert.deepEqual(requested, ["c1"]);
  assert.equal(reached, 5);
  assert.deepEqual(cursors, [null, "c1", "c2", "c3", "c4", "c5"]);
});
