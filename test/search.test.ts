import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { EmbeddingProvider } from "../src/embeddings.js";
import type { SearchableTaskChunk, TaskChunkSearchRepository } from "../src/indexing/types.js";
import { searchRelatedTasks } from "../src/search/search-service.js";

test("searchRelatedTasks returns ranked results sorted by similarity", async () => {
  const fixture = createSearchFixture();
  const result = await searchRelatedTasks({
    query: "database",
    topK: 3,
    minSimilarity: -1,
    embeddingProvider: fixture.provider,
    repository: fixture.repository
  });

  assert.deepEqual(result.results.map((item) => item.taskText), [
    "Build database indexing",
    "Write API tests",
    "Polish local UI"
  ]);
  assert(result.results[0].similarity >= result.results[1].similarity);
  assert(result.results[1].similarity >= result.results[2].similarity);
});

test("searchRelatedTasks respects topK and minSimilarity", async () => {
  const fixture = createSearchFixture();
  const result = await searchRelatedTasks({
    query: "database",
    topK: 2,
    minSimilarity: 0.8,
    embeddingProvider: fixture.provider,
    repository: fixture.repository
  });

  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].taskText, "Build database indexing");
});

test("searchRelatedTasks rejects empty query", async () => {
  const fixture = createSearchFixture();

  await assert.rejects(
    () => searchRelatedTasks({
      query: "  ",
      embeddingProvider: fixture.provider,
      repository: fixture.repository
    }),
    /query is required/
  );
});

test("searchRelatedTasks preserves source metadata and task status", async () => {
  const fixture = createSearchFixture();
  const result = await searchRelatedTasks({
    query: "database",
    topK: 1,
    minSimilarity: -1,
    embeddingProvider: fixture.provider,
    repository: fixture.repository
  });

  assert.equal(result.results[0].sectionTitle, "Database");
  assert.equal(result.results[0].taskPath, "Project > Database > Build database indexing");
  assert.equal(result.results[0].sourceFile, "PROJECT_PLAN.md");
  assert.equal(result.results[0].lineStart, 7);
  assert.equal(result.results[0].completed, false);
});

test("searchRelatedTasks returns clear error for dimension mismatch", async () => {
  const provider = new ControlledEmbeddingProvider(new Map([["database", [1, 0]]]));
  const repository = new ControlledSearchRepository([chunk("1", "Build database indexing", [1, 0, 0])]);

  await assert.rejects(
    () => searchRelatedTasks({
      query: "database",
      embeddingProvider: provider,
      repository
    }),
    /dimension does not match indexed embedding dimension/
  );
});

test("searchRelatedTasks does not change Markdown files", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-search-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const markdown = "# Project\n\n- [ ] Keep this task\n";
  await writeFile(planPath, markdown, "utf8");

  try {
    const fixture = createSearchFixture();
    await searchRelatedTasks({
      query: "database",
      embeddingProvider: fixture.provider,
      repository: fixture.repository
    });

    assert.equal(await readFile(planPath, "utf8"), markdown);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("searchRelatedTasks does not mutate indexed chunks", async () => {
  const fixture = createSearchFixture();
  const before = fixture.repository.snapshot();

  await searchRelatedTasks({
    query: "database",
    embeddingProvider: fixture.provider,
    repository: fixture.repository
  });

  assert.deepEqual(fixture.repository.snapshot(), before);
});

function createSearchFixture(): {
  provider: ControlledEmbeddingProvider;
  repository: ControlledSearchRepository;
} {
  return {
    provider: new ControlledEmbeddingProvider(new Map([
      ["database", [1, 0, 0]]
    ])),
    repository: new ControlledSearchRepository([
      chunk("1", "Build database indexing", [1, 0, 0], { sectionTitle: "Database", lineStart: 7 }),
      chunk("2", "Write API tests", [0.5, 0.5, 0], { sectionTitle: "Testing", lineStart: 11, completed: true }),
      chunk("3", "Polish local UI", [0, 1, 0], { sectionTitle: "UI", lineStart: 15 })
    ])
  };
}

class ControlledEmbeddingProvider implements EmbeddingProvider {
  readonly name = "controlled";
  readonly model = "controlled-test-model";
  readonly dimensions: number;

  constructor(private readonly vectors: Map<string, number[]>) {
    this.dimensions = vectors.values().next().value?.length ?? 3;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.vectors.get(text) ?? [0, 0, 1]);
  }
}

interface StoredSearchChunk extends SearchableTaskChunk {
  embedding: number[];
}

class ControlledSearchRepository implements TaskChunkSearchRepository {
  constructor(private readonly chunks: StoredSearchChunk[]) {}

  async searchSimilarChunks(_projectId: string, queryEmbedding: number[], topK: number): Promise<SearchableTaskChunk[]> {
    return this.chunks
      .map((item) => ({
        ...item,
        similarity: cosineSimilarity(queryEmbedding, item.embedding)
      }))
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, topK)
      .map(({ embedding: _embedding, ...item }) => item);
  }

  snapshot(): SearchableTaskChunk[] {
    return this.chunks.map(({ embedding: _embedding, ...item }) => ({ ...item }));
  }
}

function chunk(
  id: string,
  taskText: string,
  embedding: number[],
  overrides: Partial<Omit<StoredSearchChunk, "id" | "taskText" | "embedding" | "similarity">> = {}
): StoredSearchChunk {
  return {
    id,
    taskText,
    embedding,
    taskPath: overrides.taskPath ?? `Project > ${overrides.sectionTitle ?? "Section"} > ${taskText}`,
    sectionTitle: overrides.sectionTitle ?? "Section",
    sourceFile: overrides.sourceFile ?? "PROJECT_PLAN.md",
    lineStart: overrides.lineStart ?? 1,
    completed: overrides.completed ?? false,
    similarity: 0
  };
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
