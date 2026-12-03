import assert from "node:assert/strict";
import test from "node:test";
import {
  createFilterHandlers,
  withSelectionCleared,
} from "../../src/search/search-filter-handlers.ts";

test("applies the filter change before clearing the selection", () => {
  const order = [];
  const change = withSelectionCleared(
    (value) => order.push(`filter:${value}`),
    () => order.push("clear"),
  );

  change("images");

  assert.deepEqual(order, ["filter:images", "clear"]);
});

test("forwards array filter values unchanged", () => {
  const applied = [];
  const change = withSelectionCleared(
    (value) => applied.push(value),
    () => {},
  );

  change(["image/png", "image/jpeg"]);

  assert.deepEqual(applied, [["image/png", "image/jpeg"]]);
});

function recordingSetters() {
  const calls = [];
  const setter = (name) => (value) => calls.push([name, value]);
  return {
    calls,
    setters: {
      setSelectedIndex: setter("index"),
      setSelectedMime: setter("mime"),
      setSelectedMimeMode: setter("mimeMode"),
      setSelectedTags: setter("tags"),
      setSelectedPath: setter("path"),
      setSelectedSizeMin: setter("sizeMin"),
      setSelectedSizeMax: setter("sizeMax"),
      setSelectedDateMin: setter("dateMin"),
      setSelectedDateMax: setter("dateMax"),
    },
  };
}

test("clears the selection for every single-filter change", () => {
  const { calls, setters } = recordingSetters();
  let cleared = 0;
  const handlers = createFilterHandlers(setters, () => {
    cleared += 1;
  });

  handlers.onSelectedTags(["pii.email"]);
  handlers.onSelectedMimeMode("exclude");

  assert.deepEqual(calls, [
    ["tags", ["pii.email"]],
    ["mimeMode", "exclude"],
  ]);
  assert.equal(cleared, 2);
});

test("resets every filter and clears the selection", () => {
  const { calls, setters } = recordingSetters();
  let cleared = 0;
  const handlers = createFilterHandlers(setters, () => {
    cleared += 1;
  });

  handlers.onClearFilters();

  assert.deepEqual(calls, [
    ["index", ""],
    ["mime", []],
    ["mimeMode", "include"],
    ["tags", []],
    ["path", ""],
    ["sizeMin", ""],
    ["sizeMax", ""],
    ["dateMin", ""],
    ["dateMax", ""],
  ]);
  assert.equal(cleared, 1);
});
