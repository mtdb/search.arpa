import assert from "node:assert/strict";
import test from "node:test";
import {
  applySearchPageData,
  applySearchPreparationFailure,
} from "../../src/search/search-page-state.ts";

function response(overrides = {}) {
  return {
    items: [{ ref: "one" }],
    next_cursor: "c1",
    total: 3,
    total_relation: "eq",
    warnings: ["heads up"],
    ...overrides,
  };
}

function recordingSetters(initialItems = [], previousTotal = 2) {
  const calls = { page: [], warnings: [], total: [], cursor: [], anchors: 0 };
  let items = initialItems;
  return {
    calls,
    get items() {
      return items;
    },
    setters: {
      setPage: (page) => calls.page.push(page),
      setItems: (next) => {
        items = typeof next === "function" ? next(items) : next;
      },
      setWarnings: (warnings) => calls.warnings.push(warnings),
      setTotal: (next) => {
        calls.total.push(
          typeof next === "function" ? next(previousTotal) : next,
        );
      },
      setCursor: (cursor) => calls.cursor.push(cursor),
      resetSelectionAnchor: () => {
        calls.anchors += 1;
      },
    },
  };
}

test("applies a fresh page and resets the selection anchor", () => {
  const recorder = recordingSetters([{ ref: "old" }]);

  applySearchPageData(response(), 2, false, recorder.setters);

  assert.deepEqual(recorder.items, [{ ref: "one" }]);
  assert.deepEqual(recorder.calls.page, [2]);
  assert.deepEqual(recorder.calls.warnings, [["heads up"]]);
  assert.deepEqual(recorder.calls.total, [3]);
  assert.deepEqual(recorder.calls.cursor, ["c1"]);
  assert.equal(recorder.calls.anchors, 1);
});

test("appends a page, keeps the running total and the anchor", () => {
  const recorder = recordingSetters([{ ref: "old" }]);

  applySearchPageData(response(), 3, true, recorder.setters);

  assert.deepEqual(recorder.items, [{ ref: "old" }, { ref: "one" }]);
  assert.deepEqual(recorder.calls.page, [3]);
  assert.deepEqual(recorder.calls.total, [2]);
  assert.equal(recorder.calls.anchors, 0);
});

test("reports unavailable search and clears stale results", () => {
  const recorder = recordingSetters();
  const errors = [];

  applySearchPreparationFailure(
    { status: "unavailable", reason: "Upgrade sist2." },
    false,
    {
      clearExcludedResults: () => assert.fail("should not clear facets"),
      setError: (error) => errors.push(error),
      setItems: recorder.setters.setItems,
    },
  );

  assert.deepEqual(errors, ["Upgrade sist2."]);
  assert.deepEqual(recorder.items, []);
});

test("keeps existing results when an appended page is unavailable", () => {
  const recorder = recordingSetters([{ ref: "kept" }]);

  applySearchPreparationFailure(
    { status: "unavailable", reason: "Upgrade sist2." },
    true,
    {
      clearExcludedResults: () => assert.fail("should not clear facets"),
      setError: () => {},
      setItems: recorder.setters.setItems,
    },
  );

  assert.deepEqual(recorder.items, [{ ref: "kept" }]);
});

test("clears every facet when filters exclude all results", () => {
  let cleared = 0;

  applySearchPreparationFailure({ status: "excluded" }, false, {
    clearExcludedResults: () => {
      cleared += 1;
    },
    setError: () => assert.fail("should not set an error"),
    setItems: () => assert.fail("should not touch items directly"),
  });

  assert.equal(cleared, 1);
});
