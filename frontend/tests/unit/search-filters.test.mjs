import assert from "node:assert/strict";
import test from "node:test";
import {
  mimeTypesForView,
  mimeTypesMatchNoResults,
} from "../../src/search/search-filter-utils.ts";

const mimeTypes = [
  ...Array.from({ length: 97 }, (_, index) => `application/x-type-${index}`),
  "image/jpeg",
  "image/png",
  "text/plain",
];

test("does not send every MIME facet for All or Privacy searches", () => {
  assert.deepEqual(mimeTypesForView(mimeTypes, "all", []), []);
  assert.deepEqual(mimeTypesForView(mimeTypes, "privacy", []), []);
});

test("limits view filters to matching MIME types and honors explicit selection", () => {
  assert.deepEqual(mimeTypesForView(mimeTypes, "images", []), [
    "image/jpeg",
    "image/png",
  ]);
  assert.deepEqual(mimeTypesForView(mimeTypes, "documents", []), [
    ...mimeTypes.slice(0, 97),
    "text/plain",
  ]);
  assert.deepEqual(
    mimeTypesForView(mimeTypes, "all", ["image/jpeg", "text/plain"]),
    ["image/jpeg", "text/plain"],
  );
  assert.deepEqual(
    mimeTypesForView(mimeTypes, "all", ["image/jpeg"], "exclude"),
    mimeTypes.filter((mime) => mime !== "image/jpeg"),
  );
});

test("detects selected MIME types that cannot match the active view", () => {
  const facets = [...mimeTypes, "application/pdf"];

  assert.equal(
    mimeTypesMatchNoResults(facets, "images", ["application/pdf"]),
    true,
  );
  assert.equal(
    mimeTypesMatchNoResults(facets, "images", ["application/pdf"], "exclude"),
    false,
  );
  assert.equal(
    mimeTypesMatchNoResults(facets, "images", ["image/jpeg"]),
    false,
  );
  assert.equal(mimeTypesMatchNoResults(facets, "images", []), false);
});
