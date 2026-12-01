import assert from "node:assert/strict";
import test from "node:test";
import { api } from "../../src/search/api.ts";

test("formats structured FastAPI validation errors as readable text", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        detail: [
          {
            loc: ["body", "filters", "index_ids", 0],
            msg: "Input should be a valid integer",
            type: "int_parsing",
          },
        ],
      }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );

  try {
    await assert.rejects(
      api.search("synthetic-csrf", "Test", {}, null, "relevance"),
      /filters\.index_ids\.0: Input should be a valid integer/,
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("does not stringify an unknown structured error as an object", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: { reason: "unknown" } }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });

  try {
    await assert.rejects(
      api.search("synthetic-csrf", "Test", {}, null, "relevance"),
      /Request failed \(500\)/,
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("falls back to the HTTP status when the error body is not JSON", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("Upstream unavailable", { status: 502 }),
  );

  await assert.rejects(api.session(), { message: "Request failed (502)" });
});
