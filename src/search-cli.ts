import { loadConfig } from "./config.js";
import { PostgresTaskChunkRepository } from "./db/postgres-repository.js";
import { createEmbeddingProvider } from "./embeddings.js";
import { defaultSearchProjectId, searchRelatedTasks } from "./search/search-service.js";

interface SearchCliOptions {
  query: string;
  topK: number;
  minSimilarity: number;
}

let repository: PostgresTaskChunkRepository | undefined;

try {
  const config = loadConfig();
  const options = parseArgs(process.argv.slice(2));
  const provider = createEmbeddingProvider(config);
  repository = new PostgresTaskChunkRepository(config.databaseUrl);

  await repository.connect();
  const result = await searchRelatedTasks({
    projectId: defaultSearchProjectId,
    query: options.query,
    topK: options.topK,
    minSimilarity: options.minSimilarity,
    embeddingProvider: provider,
    repository
  });

  console.log("Search complete");
  console.log(`Provider: ${result.provider}`);
  console.log(`Model: ${result.model}`);
  console.log(`Dimensions: ${result.dimensions}`);
  console.log(`Query: ${result.query}`);
  console.log(`Results: ${result.results.length}`);

  if (result.results.length === 0) {
    console.log("No related tasks found.");
  }

  for (const [index, item] of result.results.entries()) {
    console.log(`${index + 1}. ${item.taskText}`);
    console.log(`   Section: ${item.sectionTitle}`);
    console.log(`   Path: ${item.taskPath}`);
    console.log(`   Source: ${item.sourceFile}:${item.lineStart}`);
    console.log(`   Status: ${item.completed ? "completed" : "open"}`);
    console.log(`   Similarity: ${item.similarity.toFixed(4)}`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Search failed: ${message}`);
  process.exitCode = 1;
} finally {
  if (repository) {
    await repository.close();
  }
}

function parseArgs(args: string[]): SearchCliOptions {
  let query = "";
  let topK = 5;
  let minSimilarity = -1;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];

    if (arg === "--query") {
      query = requireValue(arg, next);
      index += 1;
      continue;
    }

    if (arg === "--top-k") {
      topK = Number(requireValue(arg, next));
      index += 1;
      continue;
    }

    if (arg === "--min-similarity") {
      minSimilarity = Number(requireValue(arg, next));
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!query.trim()) {
    throw new Error("--query is required");
  }

  if (!Number.isInteger(topK) || topK <= 0) {
    throw new Error("--top-k must be a positive integer");
  }

  if (Number.isNaN(minSimilarity)) {
    throw new Error("--min-similarity must be a number");
  }

  return { query, topK, minSimilarity };
}

function requireValue(flag: string, value: string | undefined): string {
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} requires a value`);
  }

  return value;
}
