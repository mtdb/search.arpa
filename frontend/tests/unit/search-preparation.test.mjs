import assert from "node:assert/strict";
import test from "node:test";
import { prepareSearch } from "../../src/search/search-preparation.ts";

function capabilities(overrides = {}) {
  return {
    upstream_reachable: true,
    compatible: true,
    version: "4.1.2",
    backend: "sist2",
    indices: [],
    models: [],
    features: {
      lexical_search: true,
      thumbnail_preview: true,
      text_preview: true,
      visual_search: false,
      trash: false,
      reconcile: false,
      refresh: false,
      reason: null,
    },
    ...overrides,
  };
}

function filters() {
  return {
    index_ids: [],
    mime_types: [],
    paths: [],
    tags: [],
    size_min: null,
    size_max: null,
    date_min: null,
    date_max: null,
  };
}

const session = { authenticated: true, csrf_token: "csrf-token" };
const filtersFor = () => filters();

test("skips searches without credentials or a term", () => {
  const withoutCsrf = prepareSearch({
    session: { authenticated: true, csrf_token: null },
    capabilities: capabilities(),
    term: "trip",
    view: "all",
    filtersFor,
  });
  assert.deepEqual(withoutCsrf, { status: "skip" });

  const blankTerm = prepareSearch({
    session,
    capabilities: capabilities(),
    term: "   ",
    view: "all",
    filtersFor,
  });
  assert.deepEqual(blankTerm, { status: "skip" });
});

test("cancels when capabilities are not loaded", () => {
  assert.deepEqual(
    prepareSearch({
      session,
      capabilities: null,
      term: "trip",
      view: "all",
      filtersFor,
    }),
    { status: "cancel" },
  );
});

test("reports why lexical search is unavailable", () => {
  const disabled = capabilities();
  disabled.features.lexical_search = false;
  disabled.features.reason = "Upgrade sist2.";

  assert.deepEqual(
    prepareSearch({
      session,
      capabilities: disabled,
      term: "trip",
      view: "all",
      filtersFor,
    }),
    { status: "unavailable", reason: "Upgrade sist2." },
  );

  disabled.features.reason = null;
  assert.deepEqual(
    prepareSearch({
      session,
      capabilities: disabled,
      term: "trip",
      view: "all",
      filtersFor,
    }),
    { status: "unavailable", reason: "Lexical search is unavailable." },
  );
});

test("marks searches whose filters exclude every MIME type", () => {
  let called = false;
  const result = prepareSearch({
    session,
    capabilities: capabilities(),
    term: "trip",
    view: "images",
    filterOverride: { ...filters(), mime_types_match_none: true },
    filtersFor: () => {
      called = true;
      return filters();
    },
  });

  assert.deepEqual(result, { status: "excluded" });
  assert.equal(called, false);
});

test("resolves filters from the view when no override is given", () => {
  const caps = capabilities();
  const expected = { ...filters(), tags: ["pii.email"] };
  const views = [];
  const result = prepareSearch({
    session,
    capabilities: caps,
    term: " trip ",
    view: "privacy",
    filtersFor: (view) => {
      views.push(view);
      return expected;
    },
  });

  assert.deepEqual(views, ["privacy"]);
  assert.deepEqual(result, {
    status: "ready",
    csrf: "csrf-token",
    capabilities: caps,
    filters: expected,
    term: "trip",
  });
});

test("parses MIME inclusion and excludes with exclusions taking precedence", () => {
  const facets = {
    mime_types: ["application/pdf", "image/png", "image/jpeg", "image/gif"].map(
      (mime_type) => ({ mime_type, count: 1 }),
    ),
    tags: [],
  };
  const result = prepareSearch({
    session,
    capabilities: capabilities(),
    term: "trip mime:image/* -mime:image/gif",
    view: "all",
    filtersFor,
    facets,
  });
  assert.equal(result.status, "ready");
  assert.equal(result.term, "trip");
  assert.deepEqual(result.filters.mime_types, ["image/png", "image/jpeg"]);
});

test("supports MIME-only searches and preserves quoted operators as text", () => {
  const facets = {
    mime_types: [{ mime_type: "application/pdf", count: 1 }],
    tags: [],
  };
  const filtered = prepareSearch({
    session,
    capabilities: capabilities(),
    term: "mime:application/pdf",
    view: "all",
    filtersFor,
    facets,
  });
  assert.equal(filtered.status, "ready");
  assert.equal(filtered.term, "");
  const literal = prepareSearch({
    session,
    capabilities: capabilities(),
    term: '"mime:application/pdf"',
    view: "all",
    filtersFor,
    facets,
  });
  assert.equal(literal.status, "ready");
  assert.equal(literal.term, "mime:application/pdf");
});

test("prefers an explicit filter override", () => {
  const override = { ...filters(), index_ids: [4] };
  const result = prepareSearch({
    session,
    capabilities: capabilities(),
    term: "trip",
    view: "all",
    filterOverride: override,
    filtersFor: () => filters(),
  });

  assert.equal(result.status, "ready");
  assert.deepEqual(result.filters, override);
});

test("large files permits an empty query only with a bounded minimum size", () => {
  const base = {
    session,
    capabilities: capabilities(),
    term: "",
    view: "large-files",
    facets: null,
  };
  const bounded = prepareSearch({
    ...base,
    filtersFor: () => ({ ...filters(), size_min: 100_000_000 }),
  });
  assert.equal(bounded.status, "ready");
  const unbounded = prepareSearch({ ...base, filtersFor });
  assert.equal(unbounded.status, "excluded");
});
