import type { EmbeddingProvider } from "../embeddings.js";
import type { SearchableTaskChunk, TaskChunkSearchRepository } from "../indexing/types.js";

export interface SearchRelatedTasksInput {
  projectId?: string;
  query: string;
  topK?: number;
  minSimilarity?: number;
  embeddingProvider: EmbeddingProvider;
  repository: TaskChunkSearchRepository;
}

export interface SearchRelatedTasksResult {
  query: string;
  topK: number;
  minSimilarity: number;
  provider: string;
  model: string;
  dimensions: number;
  results: SearchableTaskChunk[];
}

export const defaultSearchProjectId = "00000000-0000-0000-0000-000000000001";

export async function searchRelatedTasks(input: SearchRelatedTasksInput): Promise<SearchRelatedTasksResult> {
  const query = input.query.trim();
  if (!query) {
    throw new Error("query is required");
  }

  const topK = parsePositiveInteger(input.topK ?? 5, "topK");
  const minSimilarity = parseSimilarity(input.minSimilarity ?? -1);
  const [queryEmbedding] = await input.embeddingProvider.embed([query]);

  if (!queryEmbedding || queryEmbedding.length === 0) {
    throw new Error("Embedding provider returned an empty query embedding");
  }

  let results: SearchableTaskChunk[];
  try {
    results = await input.repository.searchSimilarChunks(input.projectId ?? defaultSearchProjectId, queryEmbedding, topK, {
      provider: input.embeddingProvider.name,
      model: input.embeddingProvider.model,
      dimensions: input.embeddingProvider.dimensions
    });
  } catch (error) {
    throw normalizeSearchError(error);
  }

  return {
    query,
    topK,
    minSimilarity,
    provider: input.embeddingProvider.name,
    model: input.embeddingProvider.model,
    dimensions: input.embeddingProvider.dimensions,
    results: results.filter((result) => result.similarity >= minSimilarity)
  };
}

function parsePositiveInteger(value: number, fieldName: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive integer`);
  }

  return value;
}

function parseSimilarity(value: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error("minSimilarity must be a number");
  }

  return value;
}

function normalizeSearchError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes("dimension")) {
    return new Error("Query embedding dimension does not match indexed embedding dimension. Rebuild the index with compatible EMBEDDING_PROVIDER and EMBEDDING_MODEL settings.");
  }

  return error instanceof Error ? error : new Error(message);
}
