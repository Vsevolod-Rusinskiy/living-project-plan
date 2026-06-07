import type { ExistingTaskChunk, SearchableTaskChunk, TaskChunkInput, TaskChunkRepository, TaskChunkSearchRepository } from "./types.js";

interface StoredChunk extends TaskChunkInput {
  id: string;
  projectId: string;
}

export class MemoryTaskChunkRepository implements TaskChunkRepository, TaskChunkSearchRepository {
  private readonly chunks = new Map<string, StoredChunk>();

  async ensureProject(): Promise<void> {
    return;
  }

  async listChunks(projectId: string, sourceFile: string): Promise<ExistingTaskChunk[]> {
    return [...this.chunks.values()]
      .filter((chunk) => chunk.projectId === projectId && chunk.sourceFile === sourceFile)
      .map((chunk) => ({
        id: chunk.id,
        sourceFile: chunk.sourceFile,
        lineStart: chunk.lineStart,
        contentHash: chunk.contentHash,
        embeddingProvider: chunk.embeddingProvider,
        embeddingModel: chunk.embeddingModel,
        embeddingDimensions: chunk.embeddingDimensions
      }));
  }

  async insertChunk(projectId: string, chunk: TaskChunkInput): Promise<void> {
    this.chunks.set(key(projectId, chunk.sourceFile, chunk.lineStart), {
      ...chunk,
      id: crypto.randomUUID(),
      projectId
    });
  }

  async updateChunk(projectId: string, chunk: TaskChunkInput): Promise<void> {
    this.chunks.set(key(projectId, chunk.sourceFile, chunk.lineStart), {
      ...chunk,
      id: this.chunks.get(key(projectId, chunk.sourceFile, chunk.lineStart))?.id ?? crypto.randomUUID(),
      projectId
    });
  }

  async deleteChunks(projectId: string, sourceFile: string, lineStarts: number[]): Promise<void> {
    for (const lineStart of lineStarts) {
      this.chunks.delete(key(projectId, sourceFile, lineStart));
    }
  }

  async searchSimilarChunks(projectId: string, queryEmbedding: number[], topK: number): Promise<SearchableTaskChunk[]> {
    return [...this.chunks.values()]
      .filter((chunk) => chunk.projectId === projectId)
      .map((chunk) => ({
        id: chunk.id,
        taskText: chunk.taskText,
        taskPath: chunk.taskPath,
        sectionTitle: chunk.sectionTitle,
        sourceFile: chunk.sourceFile,
        lineStart: chunk.lineStart,
        completed: chunk.completed,
        similarity: cosineSimilarity(queryEmbedding, chunk.embedding)
      }))
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, topK);
  }

  count(): number {
    return this.chunks.size;
  }
}

function key(projectId: string, sourceFile: string, lineStart: number): string {
  return `${projectId}:${sourceFile}:${lineStart}`;
}

function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length !== right.length) {
    throw new Error("dimension mismatch");
  }

  const dot = left.reduce((sum, value, index) => sum + value * right[index], 0);
  const leftMagnitude = Math.sqrt(left.reduce((sum, value) => sum + value * value, 0));
  const rightMagnitude = Math.sqrt(right.reduce((sum, value) => sum + value * value, 0));
  return dot / (leftMagnitude * rightMagnitude);
}
