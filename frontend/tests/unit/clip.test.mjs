import assert from "node:assert/strict";
import test from "node:test";
import { inferClipText } from "../../src/search/clip-inference-core.ts";
import { encodeClipText } from "../../src/search/clip-tokenizer.ts";
import {
  ClipVectorError,
  extractClipEmbedding,
} from "../../src/search/clip-vector.ts";

const tokenizer = {
  encoder: {
    b: 1,
    e: 2,
    a: 3,
    c: 4,
    "h</w>": 5,
    "a</w>": 6,
  },
  bpe_ranks: {},
};

test("encodes a lexical token into sist2's CLIP tensor shape", () => {
  const tokens = encodeClipText("  beach   ", tokenizer);

  assert.equal(tokens.length, 77);
  assert.deepEqual(
    Array.from(tokens.slice(0, 7)),
    [49_406, 1, 2, 3, 4, 5, 49_407],
  );
  assert.equal(
    tokens.slice(7).every((token) => token === 0),
    true,
  );
});

test("uses OpenAI CLIP's byte map for UTF-8 bytes outside visible ranges", () => {
  const accentedTokenizer = {
    encoder: { Ã: 8, "Ń</w>": 9 },
    bpe_ranks: {},
  };

  const tokens = encodeClipText("í", accentedTokenizer);

  assert.deepEqual(Array.from(tokens.slice(0, 4)), [49_406, 8, 9, 49_407]);
});

test("adds end token after truncating the content to 76 positions", () => {
  const tokens = encodeClipText("a ".repeat(80), tokenizer);

  assert.equal(tokens.length, 77);
  assert.equal(tokens[0], 49_406);
  assert.equal(tokens[75], 6);
  assert.equal(tokens[76], 49_407);
});

test("rejects tokens missing from the configured vocabulary", () => {
  assert.throws(
    () => encodeClipText("snow", tokenizer),
    /tokenizer is incompatible/,
  );
});

test("selects only a finite 512-value model output", () => {
  const output = new Float32Array(512).fill(0.25);

  assert.deepEqual(
    extractClipEmbedding({
      hidden_state: { size: 32, data: new Float32Array(32) },
      text_embedding: { size: 512, data: output },
    }),
    Array.from(output),
  );
  assert.throws(
    () => extractClipEmbedding({ hidden_state: { size: 3, data: [1, 2, 3] } }),
    ClipVectorError,
  );
  assert.throws(
    () =>
      extractClipEmbedding({
        output: { size: 512, data: new Float32Array(512).fill(Number.NaN) },
      }),
    ClipVectorError,
  );
});

test("sends the encoded fixed-shape tensor through a synthetic session", async () => {
  class SyntheticTensor {
    constructor(type, data, dims) {
      this.type = type;
      this.data = data;
      this.dims = dims;
      this.size = data.length;
    }
  }

  let received;
  const output = new Float32Array(512).fill(0.125);
  const session = {
    async run(feeds) {
      received = feeds.input_ids;
      return { text_embedding: { size: 512, data: output } };
    },
  };

  const vector = await inferClipText(
    session,
    SyntheticTensor,
    "beach",
    tokenizer,
  );

  assert.equal(received.type, "int32");
  assert.deepEqual(received.dims, [1, 77]);
  assert.equal(received.data.length, 77);
  assert.equal(vector.length, 512);
  assert.equal(vector[0], 0.125);
});
