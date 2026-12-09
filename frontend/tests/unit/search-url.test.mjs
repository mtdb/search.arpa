import assert from "node:assert/strict";
import test from "node:test";
import {
  appendSearchUrlState,
  applySearchUrlState,
  dateEndEpoch,
  dateStartEpoch,
  isVisualSearchMode,
  parseNonNegativeInteger,
  parseSearchUrlState,
  rangeFilters,
} from "../../src/search/search-url.ts";

test("appends repeated and optional search state parameters", () => {
  const params = new URLSearchParams();
  appendSearchUrlState(params, {
    query: "summer trip",
    view: "images",
    index: "12",
    mime: ["image/jpeg", "image/png"],
    mimeMode: "exclude",
    tags: ["saved", "family photos"],
    sort: "modified",
    path: "Trips/2025",
    sizeMin: "1000",
    sizeMax: "5000",
    dateMin: "2025-01-01",
    dateMax: "2025-12-31",
  });

  assert.deepEqual(
    [...params.entries()],
    [
      ["index_id", "12"],
      ["mime_type", "image/jpeg"],
      ["mime_type", "image/png"],
      ["mime_mode", "exclude"],
      ["tag", "saved"],
      ["tag", "family photos"],
      ["sort", "modified"],
      ["path", "Trips/2025"],
      ["size_min", "1000"],
      ["size_max", "5000"],
      ["date_min", "2025-01-01"],
      ["date_max", "2025-12-31"],
    ],
  );
});

test("omits defaults and empty filter values", () => {
  const params = new URLSearchParams();
  appendSearchUrlState(params, {
    query: "all files",
    view: "all",
    index: "",
    mime: [],
    mimeMode: "exclude",
    tags: [],
    sort: "relevance",
    path: "",
    sizeMin: "",
    sizeMax: "",
    dateMin: "",
    dateMax: "",
  });

  assert.equal(params.toString(), "");
});

test("parses defaults and drops invalid history values", () => {
  assert.deepEqual(parseSearchUrlState(""), {
    query: "",
    view: "all",
    index: "",
    mime: [],
    mimeMode: "include",
    tags: [],
    sort: "relevance",
    path: "",
    sizeMin: "",
    sizeMax: "",
    dateMin: "",
    dateMax: "",
  });

  assert.deepEqual(
    parseSearchUrlState(
      "?q=summer&view=unknown&index_id=abc&sort=bogus&size_min=-1&size_max=1.5&date_min=2025-02-30&date_max=2025-13-01",
    ),
    {
      query: "summer",
      view: "all",
      index: "",
      mime: [],
      mimeMode: "include",
      tags: [],
      sort: "relevance",
      path: "",
      sizeMin: "",
      sizeMax: "",
      dateMin: "",
      dateMax: "",
    },
  );
});

test("parses a full history entry, deduplicating repeated MIME types", () => {
  const state = parseSearchUrlState(
    "?q=summer+trip&view=images&index_id=12&mime_type=image/jpeg&mime_type=image/jpeg&mime_type=&mime_mode=exclude&tag=family&tag=trips&sort=size&path=Trips%2F2025&size_min=1000&size_max=5000&date_min=2025-01-01&date_max=2025-12-31",
  );

  assert.deepEqual(state, {
    query: "summer trip",
    view: "images",
    index: "12",
    mime: ["image/jpeg"],
    mimeMode: "exclude",
    tags: ["family", "trips"],
    sort: "size",
    path: "Trips/2025",
    sizeMin: "1000",
    sizeMax: "5000",
    dateMin: "2025-01-01",
    dateMax: "2025-12-31",
  });
});

test("detects visual mode only for the explicit query parameter", () => {
  assert.equal(isVisualSearchMode("?mode=visual"), true);
  assert.equal(isVisualSearchMode("?view=images"), false);
  assert.equal(isVisualSearchMode(""), false);
});

test("applies a history entry to every state setter and clears selection", () => {
  const calls = [];
  const record = (name) => (value) => calls.push([name, value]);
  applySearchUrlState(
    {
      query: "trip",
      view: "documents",
      index: "3",
      mime: ["application/pdf"],
      mimeMode: "exclude",
      tags: ["pii.email"],
      sort: "modified",
      path: "Docs",
      sizeMin: "10",
      sizeMax: "20",
      dateMin: "2025-01-01",
      dateMax: "2025-01-31",
    },
    {
      setQuery: record("query"),
      setView: record("view"),
      clearSelection: () => calls.push(["clearSelection"]),
      setSelectedIndex: record("index"),
      setSelectedMime: record("mime"),
      setSelectedMimeMode: record("mimeMode"),
      setSelectedTags: record("tags"),
      setSelectedSort: record("sort"),
      setSelectedPath: record("path"),
      setSelectedSizeMin: record("sizeMin"),
      setSelectedSizeMax: record("sizeMax"),
      setSelectedDateMin: record("dateMin"),
      setSelectedDateMax: record("dateMax"),
    },
  );

  assert.deepEqual(
    calls.map(([name]) => name),
    [
      "query",
      "view",
      "clearSelection",
      "index",
      "mime",
      "mimeMode",
      "tags",
      "sort",
      "path",
      "sizeMin",
      "sizeMax",
      "dateMin",
      "dateMax",
    ],
  );
  assert.deepEqual(calls[0], ["query", "trip"]);
});

test("converts path and range inputs into filter bounds", () => {
  assert.deepEqual(
    rangeFilters({
      path: "",
      sizeMin: "",
      sizeMax: "",
      dateMin: "",
      dateMax: "",
    }),
    {
      paths: [],
      size_min: null,
      size_max: null,
      date_min: null,
      date_max: null,
    },
  );

  assert.deepEqual(
    rangeFilters({
      path: "Trips/2025",
      sizeMin: "1024",
      sizeMax: "4096",
      dateMin: "2025-01-01",
      dateMax: "2025-01-31",
    }),
    {
      paths: ["Trips/2025"],
      size_min: 1024,
      size_max: 4096,
      date_min: Date.UTC(2025, 0, 1) / 1000,
      date_max: Date.UTC(2025, 0, 31) / 1000 + 86_399,
    },
  );
});

test("parses non-negative integers and inclusive date ranges", () => {
  assert.equal(parseNonNegativeInteger("0"), 0);
  assert.equal(parseNonNegativeInteger("42"), 42);
  assert.equal(parseNonNegativeInteger(""), null);
  assert.equal(parseNonNegativeInteger("-1"), null);
  assert.equal(parseNonNegativeInteger("4.2"), null);
  assert.equal(parseNonNegativeInteger("99999999999999999999"), null);

  assert.equal(dateStartEpoch(""), null);
  assert.equal(dateStartEpoch("2025-02-30"), null);
  assert.equal(dateStartEpoch("2025-01-01"), Date.UTC(2025, 0, 1) / 1000);
  assert.equal(
    dateEndEpoch("2025-01-01"),
    Date.UTC(2025, 0, 1) / 1000 + 86_399,
  );
  assert.equal(dateEndEpoch(""), null);
});

test("restores large files browsing with size sort and threshold", () => {
  const state = parseSearchUrlState("?view=large-files&size_min=500000000");
  assert.equal(state.view, "large-files");
  assert.equal(state.sort, "size");
  assert.equal(state.sizeMin, "500000000");
});
