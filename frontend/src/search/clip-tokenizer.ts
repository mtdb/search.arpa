export type ClipTokenizerData = {
  encoder: Record<string, number>;
  bpe_ranks: Record<string, number>;
};

export class ClipTokenizerError extends Error {}

const START_TOKEN = 49_406;
const END_TOKEN = 49_407;
const CONTEXT_LENGTH = 77;
const TOKEN_PATTERN =
  /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+/gu;

function byteEncoder(): Map<number, string> {
  const visible = [
    ...Array.from({ length: 94 }, (_, index) => index + 33),
    ...Array.from({ length: 12 }, (_, index) => index + 161),
    ...Array.from({ length: 82 }, (_, index) => index + 174),
  ];
  const mappedCodepoints = [...visible];
  for (let byte = 0; byte < 256; byte += 1) {
    if (!visible.includes(byte))
      mappedCodepoints.push(256 + mappedCodepoints.length - visible.length);
  }
  const byteValues = [...visible];
  for (let byte = 0; byte < 256; byte += 1) {
    if (!visible.includes(byte)) byteValues.push(byte);
  }
  return new Map(
    byteValues.map((byte, index) => [
      byte,
      String.fromCodePoint(mappedCodepoints[index]),
    ]),
  );
}

const BYTE_ENCODER = byteEncoder();

function adjacentPairs(symbols: string[]): [string, string][] {
  return symbols.slice(1).map((symbol, index) => [symbols[index], symbol]);
}

function mergeToken(token: string, ranks: Record<string, number>): string[] {
  const symbols = Array.from(token);
  if (symbols.length === 0) return [];
  symbols[symbols.length - 1] += "</w>";

  while (symbols.length > 1) {
    const pairs = adjacentPairs(symbols);
    let bestPair: [string, string] | undefined;
    let bestRank = Number.POSITIVE_INFINITY;
    for (const pair of pairs) {
      const rank = ranks[[pair[0], pair[1]].join("`")];
      if (rank !== undefined && rank < bestRank) {
        bestPair = pair;
        bestRank = rank;
      }
    }
    if (!bestPair) break;

    const merged: string[] = [];
    for (let index = 0; index < symbols.length; ) {
      if (
        index + 1 < symbols.length &&
        symbols[index] === bestPair[0] &&
        symbols[index + 1] === bestPair[1]
      ) {
        merged.push(`${symbols[index]}${symbols[index + 1]}`);
        index += 2;
      } else {
        merged.push(symbols[index]);
        index += 1;
      }
    }
    symbols.splice(0, symbols.length, ...merged);
  }
  return symbols;
}

export function encodeClipText(
  text: string,
  tokenizer: ClipTokenizerData,
): Int32Array {
  if (!text.trim()) throw new ClipTokenizerError("enter a visual search query");
  const normalized = text.trim().replace(/\s+/g, " ").toLowerCase();
  const pieces = normalized.match(TOKEN_PATTERN) ?? [];
  const tokenIds = [START_TOKEN];
  for (const piece of pieces) {
    const encoded = Array.from(new TextEncoder().encode(piece), (byte) => {
      const character = BYTE_ENCODER.get(byte);
      if (character === undefined) {
        throw new ClipTokenizerError("the local CLIP byte map is invalid");
      }
      return character;
    }).join("");
    for (const token of mergeToken(encoded, tokenizer.bpe_ranks)) {
      const tokenId = tokenizer.encoder[token];
      if (!Number.isInteger(tokenId)) {
        throw new ClipTokenizerError(
          "the local CLIP tokenizer is incompatible",
        );
      }
      tokenIds.push(tokenId);
    }
  }
  tokenIds.length = Math.min(tokenIds.length, CONTEXT_LENGTH - 1);
  tokenIds.push(END_TOKEN);
  while (tokenIds.length < CONTEXT_LENGTH) tokenIds.push(0);
  return Int32Array.from(tokenIds);
}
