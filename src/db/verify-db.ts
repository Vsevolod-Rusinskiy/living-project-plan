import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { loadConfig } from "../config.js";
import { FakeEmbeddingProvider } from "../embeddings.js";
import { indexProjectPlan } from "../indexing/index-service.js";
import { searchRelatedTasks } from "../search/search-service.js";
import { PostgresTaskChunkRepository } from "./postgres-repository.js";

const config = loadConfig();
const projectId = randomUUID();
let tempDir: string | undefined;
let client: pg.Client | undefined;
let repository: PostgresTaskChunkRepository | undefined;

try {
  client = new pg.Client({ connectionString: config.databaseUrl });
  await connectOrExplain(client);
  await assertVectorExtension(client);
  await assertMigrationTables(client);
  await assertEmbeddingDimensions(client);

  tempDir = await mkdtemp(join(tmpdir(), "living-project-plan-db-smoke-"));
  const planPath = join(tempDir, "PROJECT_PLAN.md");
  const provider = new FakeEmbeddingProvider({
    model: "nomic-embed-text-v2-moe",
    dimensions: 768
  });
  repository = new PostgresTaskChunkRepository(config.databaseUrl);
  await repository.connect();

  await writeFile(planPath, initialPlan(), "utf8");
  const initial = await indexProjectPlan({
    planPath,
    projectId,
    projectName: "DB smoke test project",
    repository,
    embeddingProvider: provider
  });
  assert(initial.indexed > 0, "initial indexing should index at least one chunk");
  const initialCount = await countChunks(client, projectId);
  assert(initialCount === initial.indexed, "chunk count should match initial indexed count");

  const repeat = await indexProjectPlan({
    planPath,
    projectId,
    projectName: "DB smoke test project",
    repository,
    embeddingProvider: provider
  });
  assert(repeat.indexed === 0, "repeat indexing should not create chunks");
  assert(repeat.updated === 0, "repeat indexing should not update unchanged chunks");
  assert(repeat.removed === 0, "repeat indexing should not remove unchanged chunks");
  assert(repeat.unchanged > 0, "repeat indexing should report unchanged chunks");
  assert(await countChunks(client, projectId) === initialCount, "repeat indexing should not create duplicates");

  await writeFile(planPath, changedPlan(), "utf8");
  const changed = await indexProjectPlan({
    planPath,
    projectId,
    projectName: "DB smoke test project",
    repository,
    embeddingProvider: provider
  });
  assert(changed.updated > 0, "changed task should update at least one chunk");

  await writeFile(planPath, removedTaskPlan(), "utf8");
  const removed = await indexProjectPlan({
    planPath,
    projectId,
    projectName: "DB smoke test project",
    repository,
    embeddingProvider: provider
  });
  assert(removed.removed > 0, "removed task should delete at least one stale chunk");
  assert(await countEmptySectionChunks(client, projectId) === 0, "empty section should not be indexed");

  const search = await searchRelatedTasks({
    projectId,
    query: "Completed setup updated",
    topK: 2,
    minSimilarity: -1,
    embeddingProvider: provider,
    repository
  });
  assert(search.results.length > 0, "semantic retrieval should return at least one chunk");
  assert(search.results.length <= 2, "semantic retrieval should respect topK");
  assert(isSortedBySimilarity(search.results), "semantic retrieval should be sorted by similarity");

  await cleanupDatabase(client, projectId);
  assert(await countChunks(client, projectId) === 0, "temporary chunks should be removed");
  assert(await countProjectRows(client, projectId) === 0, "temporary project should be removed");

  console.log("Database smoke test passed");
  console.log("- PostgreSQL connection: ok");
  console.log("- pgvector extension: ok");
  console.log("- migration tables: ok");
  console.log("- embedding dimensions: ok");
  console.log("- initial indexing: ok");
  console.log("- repeat indexing without duplicates: ok");
  console.log("- changed task update: ok");
  console.log("- removed task cleanup: ok");
  console.log("- semantic retrieval: ok");
  console.log("- temporary database rows removed: ok");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (repository) {
    await repository.close().catch(() => undefined);
  }

  if (client) {
    await cleanupDatabase(client, projectId).catch(() => undefined);
    await client.end().catch(() => undefined);
  }

  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function connectOrExplain(client: pg.Client): Promise<void> {
  try {
    await client.connect();
    await client.query("SELECT 1");
  } catch (error) {
    throw new Error([
      "Could not connect to PostgreSQL for verify:db.",
      "Run:",
      "  npm run db:up",
      "  npm run db:migrate",
      `Details: ${formatError(error)}`
    ].join("\n"));
  }
}

async function assertVectorExtension(client: pg.Client): Promise<void> {
  const result = await client.query<{ exists: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS exists"
  );
  assert(result.rows[0]?.exists === true, "pgvector extension is missing. Run npm run db:migrate.");
}

async function assertMigrationTables(client: pg.Client): Promise<void> {
  const result = await client.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [["projects", "task_chunks"]]
  );
  const tables = new Set(result.rows.map((row) => row.table_name));
  assert(tables.has("projects") && tables.has("task_chunks"), "Migration tables are missing. Run npm run db:migrate.");
}

async function assertEmbeddingDimensions(client: pg.Client): Promise<void> {
  const result = await client.query<{ column_type: string }>(
    `SELECT format_type(attribute.atttypid, attribute.atttypmod) AS column_type
     FROM pg_attribute attribute
     JOIN pg_class class ON class.oid = attribute.attrelid
     JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
     WHERE namespace.nspname = 'public'
       AND class.relname = 'task_chunks'
       AND attribute.attname = 'embedding'
       AND NOT attribute.attisdropped`
  );
  assert(result.rows[0]?.column_type === "vector(768)", "task_chunks.embedding must be vector(768). Run npm run db:migrate, then npm run index:reset.");
}

async function countChunks(client: pg.Client, projectId: string): Promise<number> {
  const result = await client.query<{ count: string }>("SELECT COUNT(*) AS count FROM task_chunks WHERE project_id = $1", [projectId]);
  return Number(result.rows[0]?.count ?? 0);
}

async function countProjectRows(client: pg.Client, projectId: string): Promise<number> {
  const result = await client.query<{ count: string }>("SELECT COUNT(*) AS count FROM projects WHERE id = $1", [projectId]);
  return Number(result.rows[0]?.count ?? 0);
}

async function countEmptySectionChunks(client: pg.Client, projectId: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM task_chunks WHERE project_id = $1 AND section_title = 'Empty Section'",
    [projectId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function cleanupDatabase(client: pg.Client, projectId: string): Promise<void> {
  await client.query("DELETE FROM projects WHERE id = $1", [projectId]);
}

function initialPlan(): string {
  return `# Smoke Test Project

## Build

- [x] Completed setup
- [ ] Open implementation
  - [x] Nested complete
  - [ ] Nested open

## Empty Section

## Follow Up

- [ ] Later task
`;
}

function changedPlan(): string {
  return `# Smoke Test Project

## Build

- [x] Completed setup updated
- [ ] Open implementation
  - [x] Nested complete
  - [ ] Nested open

## Empty Section

## Follow Up

- [ ] Later task
`;
}

function removedTaskPlan(): string {
  return `# Smoke Test Project

## Build

- [x] Completed setup updated
- [ ] Open implementation
  - [x] Nested complete

## Empty Section

## Follow Up

- [ ] Later task
`;
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function isSortedBySimilarity(results: Array<{ similarity: number }>): boolean {
  return results.every((result, index) => index === 0 || results[index - 1].similarity >= result.similarity);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
