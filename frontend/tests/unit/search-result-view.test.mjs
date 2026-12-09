import assert from "node:assert/strict";
import test from "node:test";
import {
  buildResultMessages,
  displayText,
  formatImageMetadata,
  formatModifiedDate,
  formatSelectionSummary,
  formatSize,
  formatTextMetadata,
  resultCountLabel,
  visiblePageNumbers,
} from "../../src/search/search-result-view.ts";

const baseMessageInput = {
  error: null,
  warnings: [],
  view: "all",
  privacyTagCount: 0,
  selectedTags: [],
  loading: false,
  itemCount: 3,
  query: "trip",
};

test("reports errors before warnings and other feedback", () => {
  const messages = buildResultMessages({
    ...baseMessageInput,
    error: "Search failed.",
    warnings: ["first warning", "second warning"],
  });

  assert.deepEqual(
    messages.map(({ id, text, tone, role }) => ({ id, text, tone, role })),
    [
      { id: "error", text: "Search failed.", tone: "error", role: "alert" },
      {
        id: "warning-0",
        text: "first warning",
        tone: "quiet",
        role: "status",
      },
      {
        id: "warning-1",
        text: "second warning",
        tone: "quiet",
        role: "status",
      },
    ],
  );
});

test("explains missing and unfiltered privacy tags", () => {
  const missing = buildResultMessages({
    ...baseMessageInput,
    view: "privacy",
    privacyTagCount: 0,
  });
  assert.deepEqual(
    missing.map((message) => message.id),
    ["privacy-unavailable"],
  );

  const unfiltered = buildResultMessages({
    ...baseMessageInput,
    view: "privacy",
    privacyTagCount: 4,
  });
  assert.deepEqual(
    unfiltered.map((message) => message.id),
    ["privacy-all"],
  );

  const filtered = buildResultMessages({
    ...baseMessageInput,
    view: "privacy",
    privacyTagCount: 4,
    selectedTags: ["pii.email"],
  });
  assert.deepEqual(filtered, []);
});

test("shows loading and empty states only when they apply", () => {
  const loading = buildResultMessages({
    ...baseMessageInput,
    loading: true,
    itemCount: 0,
  });
  assert.deepEqual(loading, [
    { id: "loading", text: "Searching…", tone: "quiet", live: "polite" },
  ]);

  const empty = buildResultMessages({
    ...baseMessageInput,
    itemCount: 0,
  });
  assert.deepEqual(
    empty.map((message) => message.id),
    ["empty"],
  );

  assert.deepEqual(
    buildResultMessages({ ...baseMessageInput, itemCount: 0, query: "" }),
    [],
  );
  assert.deepEqual(
    buildResultMessages({
      ...baseMessageInput,
      itemCount: 0,
      error: "Search failed.",
    }).map((message) => message.id),
    ["error"],
  );
});

test("keeps at most seven page numbers around the current page", () => {
  assert.deepEqual(
    visiblePageNumbers({
      page: 1,
      total: 300,
      pageSize: 30,
      hasNextPage: true,
    }),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    visiblePageNumbers({
      page: 5,
      total: 300,
      pageSize: 30,
      hasNextPage: true,
    }),
    [2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    visiblePageNumbers({
      page: 10,
      total: 300,
      pageSize: 30,
      hasNextPage: false,
    }),
    [7, 8, 9, 10, 11, 12, 13],
  );
});

test("limits the page window to one extra page when the total is unknown", () => {
  assert.deepEqual(
    visiblePageNumbers({
      page: 1,
      total: null,
      pageSize: 30,
      hasNextPage: true,
    }),
    [1, 2],
  );
  assert.deepEqual(
    visiblePageNumbers({
      page: 2,
      total: null,
      pageSize: 30,
      hasNextPage: false,
    }),
    [1, 2],
  );
});

test("labels the result count, unknown total and tagged results", () => {
  assert.deepEqual(resultCountLabel(null, false), {
    text: "Results",
    suffixes: ["total unknown"],
  });
  assert.deepEqual(resultCountLabel(1, true), {
    text: "1 result",
    suffixes: ["tagged results"],
  });
  assert.deepEqual(resultCountLabel(2500, false), {
    text: "2,500 results",
    suffixes: [],
  });
});

test("formats byte sizes across unit boundaries", () => {
  assert.equal(formatSize(null), null);
  assert.equal(formatSize(Number.NaN), null);
  assert.equal(formatSize(0), "0 B");
  assert.equal(formatSize(1023), "1023 B");
  assert.equal(formatSize(1024), "1.0 KB");
  assert.equal(formatSize(10 * 1024), "10 KB");
  assert.equal(formatSize(1536), "1.5 KB");
  assert.equal(formatSize(3 * 1024 ** 3), "3.0 GB");
  assert.equal(formatSize(2048 * 1024 ** 3), "2.0 TB");
});

test("formats dates and rejects invalid input", () => {
  assert.equal(formatModifiedDate(null), null);
  assert.equal(formatModifiedDate("not a date"), null);
  assert.equal(
    formatModifiedDate("2025-03-04T12:00:00Z"),
    new Date("2025-03-04T12:00:00Z").toLocaleDateString(),
  );
  assert.equal(displayText("path/to/file"), "path/to/file");
  assert.equal(displayText(""), null);
  assert.equal(displayText(null), null);
});

test("joins the available metadata parts", () => {
  const modified = new Date("2025-03-04T12:00:00Z").toLocaleDateString();
  assert.equal(
    formatTextMetadata({
      display_path: "Trips/coast.jpg",
      mime_type: "image/jpeg",
      size_bytes: 2048,
      modified_at: "2025-03-04T12:00:00Z",
    }),
    `Trips/coast.jpg · image/jpeg · 2.0 KB · ${modified}`,
  );
  assert.equal(
    formatTextMetadata(
      {
        display_path: "Trips/coast.jpg",
        mime_type: "image/jpeg",
        size_bytes: 2048,
        modified_at: "2025-03-04T12:00:00Z",
      },
      false,
    ),
    `Trips/coast.jpg · image/jpeg · ${modified}`,
  );
  assert.equal(
    formatTextMetadata({
      display_path: "",
      mime_type: null,
      size_bytes: null,
      modified_at: null,
    }),
    "",
  );
  assert.equal(
    formatImageMetadata({
      display_path: "Trips/coast.webp",
      mime_type: "image/webp",
      size_bytes: null,
      modified_at: null,
    }),
    "image/webp",
  );
});

test("summarizes the selection size", () => {
  assert.equal(formatSelectionSummary([]), "0 selected · 0 B");
  assert.equal(
    formatSelectionSummary([
      { size_bytes: 1024 },
      { size_bytes: 2048 },
      { size_bytes: null },
    ]),
    "3 selected · 3.0 KB",
  );
});
