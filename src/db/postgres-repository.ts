import { randomUUID } from "node:crypto";
import pg from "pg";
import type {
  ExistingTaskChunk,
  SearchableTaskChunk,
  TaskChunkInput,
  TaskChunkRepository,
  TaskChunkSearchRepository
} from "../indexing/types.js";

export class PostgresTaskChunkRepository implements TaskChunkRepository, TaskChunkSearchRepository {
  private readonly client: pg.Client;

  constructor(databaseUrl: string) {
    this.client = new pg.Client({ connectionString: databaseUrl });
  }

  async connect(): Promise<void> {
    try {
      await this.client.connect();
    } catch (error) {
      throw new Error(`Could not connect to PostgreSQL. Is it running? Run npm run db:up first. ${formatError(error)}`);
    }
  }

  async ensureProject(input: {
    id: string;
    name: string;
    rootPath: string;
    planPath: string;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO projects (id, name, root_path, plan_path)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         root_path = EXCLUDED.root_path,
         plan_path = EXCLUDED.plan_path,
         updated_at = NOW()`,
      [input.id, input.name, input.rootPath, input.planPath]
    );
  }

  async listChunks(projectId: string, sourceFile: string): Promise<ExistingTaskChunk[]> {
    const result = await this.client.query<{
      id: string;
      source_file: string;
      line_start: number;
      content_hash: string;
      embedding_provider: string;
      embedding_model: string;
      embedding_dimensions: number;
    }>(
      `SELECT id, source_file, line_start, content_hash, embedding_provider, embedding_model, embedding_dimensions
       FROM task_chunks
       WHERE project_id = $1 AND source_file = $2`,
      [projectId, sourceFile]
    );

    return result.rows.map((row) => ({
      id: row.id,
      sourceFile: row.source_file,
      lineStart: row.line_start,
      contentHash: row.content_hash,
      embeddingProvider: row.embedding_provider,
      embeddingModel: row.embedding_model,
      embeddingDimensions: row.embedding_dimensions
    }));
  }

  async insertChunk(projectId: string, chunk: TaskChunkInput): Promise<void> {
    await this.client.query(
      `INSERT INTO task_chunks
       (id, project_id, source_file, section_title, task_text, task_path, line_start, completed, content_hash, embedding_provider, embedding_model, embedding_dimensions, embedding)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::vector)`,
      [
        randomUUID(),
        projectId,
        chunk.sourceFile,
        chunk.sectionTitle,
        chunk.taskText,
        chunk.taskPath,
        chunk.lineStart,
        chunk.completed,
        chunk.contentHash,
        chunk.embeddingProvider,
        chunk.embeddingModel,
        chunk.embeddingDimensions,
        vectorLiteral(chunk.embedding)
      ]
    );
  }

  async updateChunk(projectId: string, chunk: TaskChunkInput): Promise<void> {
    await this.client.query(
      `UPDATE task_chunks SET
         section_title = $3,
         task_text = $4,
         task_path = $5,
         completed = $6,
         content_hash = $7,
         embedding_provider = $8,
         embedding_model = $9,
         embedding_dimensions = $10,
         embedding = $11::vector,
         updated_at = NOW()
       WHERE project_id = $1 AND source_file = $2 AND line_start = $12`,
      [
        projectId,
        chunk.sourceFile,
        chunk.sectionTitle,
        chunk.taskText,
        chunk.taskPath,
        chunk.completed,
        chunk.contentHash,
        chunk.embeddingProvider,
        chunk.embeddingModel,
        chunk.embeddingDimensions,
        vectorLiteral(chunk.embedding),
        chunk.lineStart
      ]
    );
  }

  async deleteChunks(projectId: string, sourceFile: string, lineStarts: number[]): Promise<void> {
    if (lineStarts.length === 0) {
      return;
    }

    await this.client.query(
      `DELETE FROM task_chunks
       WHERE project_id = $1 AND source_file = $2 AND line_start = ANY($3::int[])`,
      [projectId, sourceFile, lineStarts]
    );
  }

  async deleteProjectChunks(projectId: string): Promise<number> {
    const result = await this.client.query(
      `DELETE FROM task_chunks
       WHERE project_id = $1`,
      [projectId]
    );

    return result.rowCount ?? 0;
  }

  async searchSimilarChunks(
    projectId: string,
    queryEmbedding: number[],
    topK: number,
    embeddingConfig?: { provider: string; model: string; dimensions: number }
  ): Promise<SearchableTaskChunk[]> {
    try {
      if (embeddingConfig) {
        await this.assertEmbeddingConfig(projectId, embeddingConfig);
      }

      const result = await this.client.query<{
        id: string;
        task_text: string;
        task_path: string;
        section_title: string;
        source_file: string;
        line_start: number;
        completed: boolean;
        similarity: number;
      }>(
        `SELECT
           id,
           task_text,
           task_path,
           section_title,
           source_file,
           line_start,
           completed,
           1 - (embedding <=> $2::vector) AS similarity
         FROM task_chunks
         WHERE project_id = $1
         ORDER BY embedding <=> $2::vector
         LIMIT $3`,
        [projectId, vectorLiteral(queryEmbedding), topK]
      );

      return result.rows.map((row) => ({
        id: row.id,
        taskText: row.task_text,
        taskPath: row.task_path,
        sectionTitle: row.section_title,
        sourceFile: row.source_file,
        lineStart: row.line_start,
        completed: row.completed,
        similarity: Number(row.similarity)
      }));
    } catch (error) {
      if (isVectorDimensionError(error)) {
        throw new Error("Query embedding dimension does not match indexed embedding dimension. Rebuild the index with compatible EMBEDDING_PROVIDER and EMBEDDING_MODEL settings.");
      }

      throw error;
    }
  }

  async close(): Promise<void> {
    await this.client.end();
  }

  private async assertEmbeddingConfig(
    projectId: string,
    embeddingConfig: { provider: string; model: string; dimensions: number }
  ): Promise<void> {
    const result = await this.client.query<{
      embedding_provider: string;
      embedding_model: string;
      embedding_dimensions: number;
      count: string;
    }>(
      `SELECT embedding_provider, embedding_model, embedding_dimensions, COUNT(*) AS count
       FROM task_chunks
       WHERE project_id = $1
       GROUP BY embedding_provider, embedding_model, embedding_dimensions`,
      [projectId]
    );

    if (result.rows.length === 0) {
      return;
    }

    const matching = result.rows.length === 1 &&
      result.rows[0].embedding_provider === embeddingConfig.provider &&
      result.rows[0].embedding_model === embeddingConfig.model &&
      result.rows[0].embedding_dimensions === embeddingConfig.dimensions;

    if (!matching) {
      throw new Error([
        "Indexed embeddings do not match current embedding settings.",
        `Current: provider=${embeddingConfig.provider}, model=${embeddingConfig.model}, dimensions=${embeddingConfig.dimensions}.`,
        "Run npm run index:reset to rebuild task chunks with the current EMBEDDING_PROVIDER, EMBEDDING_MODEL, and EMBEDDING_DIMENSIONS."
      ].join(" "));
    }
  }
}

function vectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isVectorDimensionError(error: unknown): boolean {
  const message = formatError(error).toLowerCase();
  return message.includes("different vector dimensions") || message.includes("expected") && message.includes("dimensions");
}
