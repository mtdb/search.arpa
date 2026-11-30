import type {
  InferenceSession,
  Tensor as OrtTensor,
} from "onnxruntime-web/wasm";
import { type ClipTokenizerData, encodeClipText } from "./clip-tokenizer.ts";
import { extractClipEmbedding } from "./clip-vector.ts";

export async function inferClipText(
  session: InferenceSession,
  Tensor: typeof OrtTensor,
  text: string,
  tokenizer: ClipTokenizerData,
): Promise<number[]> {
  const input = new Tensor("int32", encodeClipText(text, tokenizer), [1, 77]);
  const outputs = await session.run({ input_ids: input });
  return extractClipEmbedding(outputs);
}
