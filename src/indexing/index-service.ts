import { dirname, resolve } from "node:path";
import type { EmbeddingProvider } from "../embeddings.js";
import { parseProjectPlanFile } from "../parser.js";
import { extractTaskChunkSources, withEmbedding } from "./chunks.js";
import type { IndexSummary, TaskChunkRepository } from "./types.js";

export interface IndexProjectOptions {
  planPath: string;
  projectId?: string;
  projectName?: string;
  repository: TaskChunkRepository;
  embeddingProvider: EmbeddingProvider;
}

export async function indexProjectPlan(options: IndexProjectOptions): Promise<IndexSummary> {
  const projectId = options.projectId ?? "00000000-0000-0000-0000-000000000001";
  const projectName = options.projectName ?? "Living Project Plan";
  const planPath = resolve(options.planPath);
  const sourceFile = "PROJECT_PLAN.md";
  const plan = await parseProjectPlanFile(planPath);
  const chunkSources = extractTaskChunkSources(plan.sections, sourceFile);
  const embeddings = await options.embeddingProvider.embed(chunkSources.map((chunk) => chunk.textForEmbedding));
  const chunks = chunkSources.map((chunk, index) => withEmbedding(chunk, embeddings[index] ?? [], {
    provider: options.embeddingProvider.name,
    model: options.embeddingProvider.model,
    dimensions: options.embeddingProvider.dimensions
  }));
  const existingChunks = await options.repository.listChunks(projectId, sourceFile);
  const existingByLine = new Map(existingChunks.map((chunk) => [chunk.lineStart, chunk]));
  const currentLineStarts = new Set(chunks.map((chunk) => chunk.lineStart));
  let indexed = 0;
  let updated = 0;
  let unchanged = 0;

  await options.repository.ensureProject({
    id: projectId,
    name: projectName,
    rootPath: dirname(planPath),
    planPath
  });

  for (const chunk of chunks) {
    const existing = existingByLine.get(chunk.lineStart);
    if (!existing) {
      await options.repository.insertChunk(projectId, chunk);
      indexed += 1;
      continue;
    }

    if (
      existing.contentHash === chunk.contentHash &&
      existing.embeddingProvider === chunk.embeddingProvider &&
      existing.embeddingModel === chunk.embeddingModel &&
      existing.embeddingDimensions === chunk.embeddingDimensions
    ) {
      unchanged += 1;
      continue;
    }

    await options.repository.updateChunk(projectId, chunk);
    updated += 1;
  }

  const removedLineStarts = existingChunks
    .filter((chunk) => !currentLineStarts.has(chunk.lineStart))
    .map((chunk) => chunk.lineStart);

  if (removedLineStarts.length > 0) {
    await options.repository.deleteChunks(projectId, sourceFile, removedLineStarts);
  }

  return {
    indexed,
    updated,
    removed: removedLineStarts.length,
    unchanged,
    provider: options.embeddingProvider.name,
    model: options.embeddingProvider.model,
    dimensions: options.embeddingProvider.dimensions
  };
}
