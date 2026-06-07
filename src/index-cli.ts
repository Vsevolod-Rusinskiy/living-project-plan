import { loadConfig } from "./config.js";
import { createEmbeddingProvider } from "./embeddings.js";
import { PostgresTaskChunkRepository } from "./db/postgres-repository.js";
import { indexProjectPlan } from "./indexing/index-service.js";
import { defaultSearchProjectId } from "./search/search-service.js";

const config = loadConfig();
const provider = createEmbeddingProvider(config);
const repository = new PostgresTaskChunkRepository(config.databaseUrl);
const reset = process.argv.includes("--reset");

try {
  await repository.connect();
  if (reset) {
    const removed = await repository.deleteProjectChunks(defaultSearchProjectId);
    console.log(`Reset indexed chunks for demo project: ${removed} removed`);
  }

  const summary = await indexProjectPlan({
    planPath: "data/workspace/PROJECT_PLAN.md",
    repository,
    embeddingProvider: provider
  });

  console.log("Index complete");
  console.log(`Provider: ${summary.provider}`);
  console.log(`Model: ${summary.model}`);
  console.log(`Dimensions: ${summary.dimensions}`);
  console.log(`Indexed: ${summary.indexed}`);
  console.log(`Updated: ${summary.updated}`);
  console.log(`Removed: ${summary.removed}`);
  console.log(`Unchanged: ${summary.unchanged}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Index failed: ${message}`);
  process.exitCode = 1;
} finally {
  await repository.close();
}
