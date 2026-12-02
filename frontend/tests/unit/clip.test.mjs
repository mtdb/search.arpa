import assert from "node:assert/strict";
import test from "node:test";
import { inferClipText } from "../../src/search/clip-inference-core.ts";
import {
  encodeClipText,
  parseClipTokenizer,
} from "../../src/search/clip-tokenizer.ts";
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

test("parses a synthetic Hugging Face BPE tokenizer into ranked merges", () => {
  const parsed = parseClipTokenizer({
    model: {
      type: "BPE",
      end_of_word_suffix: "</w>",
      vocab: {
        a: 0,
        "b</w>": 1,
        "ab</w>": 2,
        "<|startoftext|>": 49_406,
        "<|endoftext|>": 49_407,
      },
      merges: ["a b</w>"],
    },
  });

  const tokens = encodeClipText("ab", parsed);
  assert.deepEqual(Array.from(tokens.slice(0, 3)), [49_406, 2, 49_407]);
});

test("parses sist2's exported encoder and bpe_ranks tokenizer format", () => {
  const parsed = parseClipTokenizer({
    encoder: {
      a: 0,
      "b</w>": 1,
      "ab</w>": 2,
      "<|startoftext|>": 49_406,
      "<|endoftext|>": 49_407,
    },
    bpe_ranks: { "a`b</w>": 0 },
  });

  assert.deepEqual(
    Array.from(encodeClipText("ab", parsed).slice(0, 3)),
    [49_406, 2, 49_407],
  );
});

test("reselects pairs by rank after each round of non-overlapping merges", () => {
  const mergingTokenizer = {
    encoder: { aaaa: 7, "ab</w>": 8 },
    bpe_ranks: {
      '["a","b</w>"]': 0,
      '["a","a"]': 1,
      '["aa","aa"]': 2,
    },
  };

  const tokens = encodeClipText("aaaaab", mergingTokenizer);

  assert.deepEqual(Array.from(tokens.slice(0, 4)), [49_406, 7, 8, 49_407]);
});

test("rejects tokenizers with a mismatched CLIP end token", () => {
  assert.throws(
    () =>
      parseClipTokenizer({
        model: {
          type: "BPE",
          end_of_word_suffix: "</w>",
          vocab: { "<|startoftext|>": 49_406, "<|endoftext|>": 2 },
          merges: ["a b"],
        },
      }),
    /tokenizer is incompatible/,
  );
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
