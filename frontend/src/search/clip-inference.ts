import ortMjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { inferClipText } from "./clip-inference-core";
import type { ClipTokenizerData } from "./clip-tokenizer";

export { inferClipText } from "./clip-inference-core";

export class ClipInferenceError extends Error {}

export async function loadClipTextEncoder(
  model: ArrayBuffer,
  tokenizer: ClipTokenizerData,
): Promise<(text: string) => Promise<number[]>> {
  const ort = await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = {
    wasm: wasmUrl,
    mjs: ortMjsUrl,
  };
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
  return (text) => inferClipText(session, ort.Tensor, text, tokenizer);
}
