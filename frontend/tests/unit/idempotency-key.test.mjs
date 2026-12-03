import assert from "node:assert/strict";
import test from "node:test";
import { createIdempotencyKey } from "../../src/search/idempotency-key.ts";

test("uses the native UUID generator when available", () => {
  const cryptoApi = {
    randomUUID: () => "native-uuid",
    getRandomValues() {
      assert.fail("getRandomValues should not be used when randomUUID exists");
    },
  };

  assert.equal(createIdempotencyKey(cryptoApi), "native-uuid");
});

test("creates an RFC 4122 version 4 UUID with getRandomValues", () => {
  const cryptoApi = {
    getRandomValues(bytes) {
      bytes.set(Array.from({ length: 16 }, (_, index) => index));
      return bytes;
    },
  };

  assert.equal(
    createIdempotencyKey(cryptoApi),
    "00010203-0405-4607-8809-0a0b0c0d0e0f",
  );
});

test("fails clearly if no secure random generator is available", () => {
  assert.throws(
    () => createIdempotencyKey({}),
    /secure random number generator is unavailable/i,
  );
});
