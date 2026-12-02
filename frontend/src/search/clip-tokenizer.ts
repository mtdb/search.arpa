export type ClipTokenizerData = {
  encoder: Record<string, number>;
  bpe_ranks: Record<string, number>;
};

export class ClipTokenizerError extends Error {}

const START_TOKEN = 49_406;
const END_TOKEN = 49_407;
const CONTEXT_LENGTH = 77;
const MAX_VOCAB_SIZE = 100_000;
const MAX_MERGE_COUNT = 100_000;
const TOKEN_PATTERN =
  /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+/gu;

function byteEncoder(): Map<number, string> {
  const visible = new Set([
    ...Array.from({ length: 94 }, (_, index) => index + 33),
    ...Array.from({ length: 12 }, (_, index) => index + 161),
    ...Array.from({ length: 82 }, (_, index) => index + 174),
  ]);
  const encoder = new Map<number, string>();
  let nextCodepoint = 256;
  for (let byte = 0; byte < 256; byte += 1) {
    const codepoint = visible.has(byte) ? byte : nextCodepoint++;
    encoder.set(byte, String.fromCodePoint(codepoint));
  }
  return encoder;
}

const BYTE_ENCODER = byteEncoder();

function mergeToken(token: string, ranks: Record<string, number>): string[] {
  let symbols = Array.from(token);
  if (symbols.length === 0) return [];
  symbols[symbols.length - 1] += "</w>";

  while (symbols.length > 1) {
    const bestPair = lowestRankedPair(symbols, ranks);
    if (!bestPair) break;
    symbols = mergePair(symbols, bestPair);
  }
  return symbols;
}

function lowestRankedPair(
  symbols: string[],
  ranks: Record<string, number>,
): [string, string] | undefined {
  let bestPair: [string, string] | undefined;
  let bestRank = Number.POSITIVE_INFINITY;
  for (let index = 1; index < symbols.length; index += 1) {
    const pair: [string, string] = [symbols[index - 1], symbols[index]];
    const rank = ranks[JSON.stringify(pair)];
    if (rank !== undefined && rank < bestRank) {
      bestPair = pair;
      bestRank = rank;
    }
  }
  return bestPair;
}

function mergePair(
  symbols: string[],
  [left, right]: [string, string],
): string[] {
  const merged: string[] = [];
  for (let index = 0; index < symbols.length; index += 1) {
    if (symbols[index] === left && symbols[index + 1] === right) {
      merged.push(left + right);
      index += 1;
    } else {
      merged.push(symbols[index]);
    }
  }
  return merged;
}

export function parseClipTokenizer(value: unknown): ClipTokenizerData {
  if (isRecord(value) && isRecord(value.encoder) && isRecord(value.bpe_ranks)) {
    return parseSist2Tokenizer(value.encoder, value.bpe_ranks);
  }
  const model = getCompatibleBpeModel(value);
  return {
    encoder: parseVocabulary(model.vocab),
    bpe_ranks: parseMergeRanks(model.merges),
  };
}

function parseSist2Tokenizer(
  vocabulary: Record<string, unknown>,
  mergeRanks: Record<string, unknown>,
): ClipTokenizerData {
  validateVocabularyBounds(vocabulary);
  if (
    Object.keys(mergeRanks).length === 0 ||
    Object.keys(mergeRanks).length > MAX_MERGE_COUNT
  ) {
    throw tokenizerIncompatible();
  }
  const ranks = Object.create(null) as Record<string, number>;
  const seenRanks = new Set<number>();
  for (const [mergedPair, rank] of Object.entries(mergeRanks)) {
    const pair = parseSist2MergePair(mergedPair);
    if (typeof rank !== "number" || !Number.isSafeInteger(rank) || rank < 0) {
      throw tokenizerIncompatible();
    }
    if (seenRanks.has(rank)) throw tokenizerIncompatible();
    ranks[JSON.stringify(pair)] = rank;
    seenRanks.add(rank);
  }
  return { encoder: parseVocabulary(vocabulary), bpe_ranks: ranks };
}

function parseSist2MergePair(value: string): [string, string] {
  const separator = value.indexOf("`");
  if (
    separator < 1 ||
    separator === value.length - 1 ||
    value.indexOf("`", separator + 1) !== -1
  ) {
    throw tokenizerIncompatible();
  }
  return [value.slice(0, separator), value.slice(separator + 1)];
}

function getCompatibleBpeModel(value: unknown): {
  vocab: Record<string, unknown>;
  merges: unknown[];
} {
  if (!isRecord(value) || !isRecord(value.model)) {
    throw new ClipTokenizerError("the local CLIP tokenizer is invalid");
  }
  const model = value.model;
  if (model.type !== "BPE") throw tokenizerIncompatible();
  if (model.end_of_word_suffix !== "</w>") throw tokenizerIncompatible();
  if (!isRecord(model.vocab) || !Array.isArray(model.merges)) {
    throw tokenizerIncompatible();
  }
  validateTokenizerBounds(model.vocab, model.merges);
  return { vocab: model.vocab, merges: model.merges };
}

function validateTokenizerBounds(
  vocab: Record<string, unknown>,
  merges: unknown[],
): void {
  validateVocabularyBounds(vocab);
  if (merges.length === 0 || merges.length > MAX_MERGE_COUNT) {
    throw tokenizerIncompatible();
  }
}

function validateVocabularyBounds(vocab: Record<string, unknown>): void {
  if (vocab["<|startoftext|>"] !== START_TOKEN) throw tokenizerIncompatible();
  if (vocab["<|endoftext|>"] !== END_TOKEN) throw tokenizerIncompatible();
  if (Object.keys(vocab).length > MAX_VOCAB_SIZE) throw tokenizerIncompatible();
}

function parseVocabulary(
  vocab: Record<string, unknown>,
): Record<string, number> {
  const encoder = Object.create(null) as Record<string, number>;
  const tokenIds = new Set<number>();
  for (const [token, value] of Object.entries(vocab)) {
    if (!isValidVocabularyEntry(token, value, tokenIds)) {
      throw tokenizerIncompatible();
    }
    encoder[token] = value;
    tokenIds.add(value);
  }
  return encoder;
}

function isValidVocabularyEntry(
  token: string,
  value: unknown,
  tokenIds: Set<number>,
): value is number {
  if (token.length === 0 || token.length > 256) return false;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return false;
  return value >= 0 && !tokenIds.has(value);
}

function parseMergeRanks(merges: unknown[]): Record<string, number> {
  const ranks: Record<string, number> = {};
  for (const [rank, merge] of merges.entries()) {
    const pair = parseMergePair(merge);
    const key = JSON.stringify(pair);
    if (key in ranks) {
      throw new ClipTokenizerError(
        "the local CLIP tokenizer has duplicate merges",
      );
    }
    ranks[key] = rank;
  }
  return ranks;
}

function parseMergePair(value: unknown): [string, string] {
  if (typeof value !== "string") throw tokenizerIncompatible();
  const separator = value.indexOf(" ");
  if (separator < 1 || value.indexOf(" ", separator + 1) !== -1) {
    throw tokenizerIncompatible();
  }
  const left = value.slice(0, separator);
  const right = value.slice(separator + 1);
  if (left.length > 256 || right.length === 0 || right.length > 256) {
    throw tokenizerIncompatible();
  }
  return [left, right];
}

function tokenizerIncompatible(): ClipTokenizerError {
  return new ClipTokenizerError("the local CLIP tokenizer is incompatible");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
