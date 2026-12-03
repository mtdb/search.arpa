import assert from "node:assert/strict";
import test from "node:test";
import { appendSearchUrlState } from "../../src/search/search-url.ts";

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
