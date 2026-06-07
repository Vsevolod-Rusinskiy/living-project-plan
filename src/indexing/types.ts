export interface TaskChunkInput {
  sourceFile: string;
  sectionTitle: string;
  taskText: string;
  taskPath: string;
  lineStart: number;
  completed: boolean;
  contentHash: string;
  embedding: number[];
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
}

export interface ExistingTaskChunk {
  id: string;
  sourceFile: string;
  lineStart: number;
  contentHash: string;
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
}

export interface SearchableTaskChunk {
  id: string;
  taskText: string;
  taskPath: string;
  sectionTitle: string;
  sourceFile: string;
  lineStart: number;
  completed: boolean;
  similarity: number;
}

export interface TaskChunkRepository {
  ensureProject(input: {
    id: string;
    name: string;
    rootPath: string;
    planPath: string;
  }): Promise<void>;
  listChunks(projectId: string, sourceFile: string): Promise<ExistingTaskChunk[]>;
  insertChunk(projectId: string, chunk: TaskChunkInput): Promise<void>;
  updateChunk(projectId: string, chunk: TaskChunkInput): Promise<void>;
  deleteChunks(projectId: string, sourceFile: string, lineStarts: number[]): Promise<void>;
  close?(): Promise<void>;
}

export interface TaskChunkSearchRepository {
  searchSimilarChunks(
    projectId: string,
    queryEmbedding: number[],
    topK: number,
    embeddingConfig?: { provider: string; model: string; dimensions: number }
  ): Promise<SearchableTaskChunk[]>;
  close?(): Promise<void>;
}

export interface IndexSummary {
  indexed: number;
  updated: number;
  removed: number;
  unchanged: number;
  provider: string;
  model: string;
  dimensions: number;
}
