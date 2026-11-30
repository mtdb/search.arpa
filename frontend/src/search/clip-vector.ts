export class ClipVectorError extends Error {}

export type ClipOutput = {
  size: number;
  data: ArrayLike<unknown>;
};

export function extractClipEmbedding(
  outputs: Record<string, ClipOutput>,
): number[] {
  const embedding = Object.values(outputs).find(
    (output) => output.size === 512,
  );
  if (!embedding) {
    throw new ClipVectorError("the local CLIP model did not return 512 values");
  }
  const values = Array.from(embedding.data, Number);
  if (
    values.length !== 512 ||
    values.some((value) => !Number.isFinite(value))
  ) {
    throw new ClipVectorError("the local CLIP output is invalid");
  }
  return values;
}
