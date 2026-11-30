import { expect, test } from "@playwright/test";

test("runs synthetic ONNX inference locally with external requests blocked", async ({
  page,
}) => {
  const appOrigin = new URL(
    process.env.SEARCH_ARPA_APP_URL ?? "http://127.0.0.1:5173",
  ).origin;
  const requestedOrigins = new Set<string>();
  await page.route("**/*", async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (new URL(route.request().url()).pathname === "/api/session") {
      await route.fulfill({ json: { authenticated: false, csrf_token: null } });
      return;
    }
    requestedOrigins.add(origin);
    if (origin !== appOrigin) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.goto("/");

  const result = await page.evaluate(
    async (modelBytes) => {
      const inferenceModule = new URL(
        "/src/search/clip-inference.ts",
        window.location.href,
      ).href;
      const tokenizerModule = new URL(
        "/src/search/clip-tokenizer.ts",
        window.location.href,
      ).href;
      const [{ loadClipTextEncoder }, { parseClipTokenizer }] =
        await Promise.all([import(inferenceModule), import(tokenizerModule)]);
      const tokenizer = parseClipTokenizer({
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
      const infer = await loadClipTextEncoder(
        new Uint8Array(modelBytes).buffer,
        tokenizer,
      );
      const embedding = await infer("ab");
      return {
        length: embedding.length,
        first: embedding[0],
        last: embedding.at(-1),
      };
    },
    Array.from(buildConstantEmbeddingModel(512, 0.25)),
  );

  expect(result).toEqual({ length: 512, first: 0.25, last: 0.25 });
  expect([...requestedOrigins]).toEqual([appOrigin]);
});

function buildConstantEmbeddingModel(
  dimensions: number,
  value: number,
): Uint8Array {
  const tensor = join(
    varintField(1, dimensions),
    varintField(2, 1),
    ...Array.from({ length: dimensions }, () => floatField(4, value)),
    stringField(8, "text_embedding"),
  );
  const graph = join(
    stringField(2, "synthetic_clip_graph"),
    bytesField(5, tensor),
    bytesField(11, valueInfo("input_ids", 6, [1, 77])),
    bytesField(12, valueInfo("text_embedding", 1, [dimensions])),
  );
  const opset = varintField(2, 13);
  return join(
    varintField(1, 8),
    stringField(2, "search-arpa synthetic ONNX fixture"),
    bytesField(7, graph),
    bytesField(8, opset),
  );
}

function valueInfo(
  name: string,
  elementType: number,
  dims: number[],
): Uint8Array {
  const shape = join(...dims.map((dim) => bytesField(1, varintField(1, dim))));
  const tensorType = join(varintField(1, elementType), bytesField(2, shape));
  return join(stringField(1, name), bytesField(2, bytesField(1, tensorType)));
}

function stringField(field: number, value: string): Uint8Array {
  return bytesField(field, new TextEncoder().encode(value));
}

function bytesField(field: number, value: Uint8Array): Uint8Array {
  return join(varint((field << 3) | 2), varint(value.length), value);
}

function varintField(field: number, value: number): Uint8Array {
  return join(varint(field << 3), varint(value));
}

function floatField(field: number, value: number): Uint8Array {
  const data = new Uint8Array(4);
  new DataView(data.buffer).setFloat32(0, value, true);
  return join(varint((field << 3) | 5), data);
}

function varint(value: number): Uint8Array {
  const encoded: number[] = [];
  let remaining = BigInt(value);
  while (remaining >= 128n) {
    encoded.push(Number(remaining & 127n) | 128);
    remaining >>= 7n;
  }
  encoded.push(Number(remaining));
  return Uint8Array.from(encoded);
}

function join(...chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const joined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}
