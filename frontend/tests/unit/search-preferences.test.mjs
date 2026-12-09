import assert from "node:assert/strict";
import test from "node:test";
import { resolveTrashControlsState } from "../../src/search/search-preferences.ts";

test("enables the preference toggle only when server Trash is available", () => {
  assert.deepEqual(resolveTrashControlsState(true, true), {
    checked: true,
    disabled: false,
    hint: null,
  });
  assert.deepEqual(resolveTrashControlsState(false, true), {
    checked: false,
    disabled: false,
    hint: null,
  });
});

test("disables and explains the toggle when server Trash is disabled or pending", () => {
  assert.deepEqual(resolveTrashControlsState(true, false), {
    checked: false,
    disabled: true,
    hint: "Trash is disabled in the server configuration.",
  });
  assert.deepEqual(resolveTrashControlsState(true, null), {
    checked: false,
    disabled: true,
    hint: "Checking whether Trash is enabled on the server.",
  });
  assert.deepEqual(resolveTrashControlsState(true, null, "Upstream down"), {
    checked: false,
    disabled: true,
    hint: "Trash availability could not be verified.",
  });
});
