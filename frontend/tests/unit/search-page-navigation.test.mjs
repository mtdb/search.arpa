import assert from "node:assert/strict";
import test from "node:test";
import { navigateToPage } from "../../src/search/search-page-navigation.ts";

test("scrolls to the top before loading a separately requested page", () => {
  const calls = [];
  const originalWindow = globalThis.window;
  globalThis.window = {
    scrollTo: (options) => calls.push(["scroll", options]),
  };

  try {
    navigateToPage(3, (page) => calls.push(["page", page]));
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }

  assert.deepEqual(calls, [
    ["scroll", { top: 0, behavior: "smooth" }],
    ["page", 3],
  ]);
});
