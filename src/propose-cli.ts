import { loadConfig } from "./config.js";
import { PostgresTaskChunkRepository } from "./db/postgres-repository.js";
import { createEmbeddingProvider } from "./embeddings.js";
import { createProposalLlmProvider } from "./proposals/llm-providers.js";
import { createPatchProposal } from "./proposals/proposal-service.js";

interface ProposeCliOptions {
  note: string;
  topK?: number;
  minSimilarity?: number;
}

let repository: PostgresTaskChunkRepository | undefined;

try {
  const config = loadConfig();
  const options = parseArgs(process.argv.slice(2));
  const embeddingProvider = createEmbeddingProvider(config);
  const llmProvider = createProposalLlmProvider(config);
  repository = new PostgresTaskChunkRepository(config.databaseUrl);

  await repository.connect();
  const preview = await createPatchProposal({
    workNote: options.note,
    topK: options.topK ?? config.retrievalTopK,
    minSimilarity: options.minSimilarity ?? config.retrievalMinSimilarity,
    embeddingProvider,
    searchRepository: repository,
    llmProvider
  });

  console.log("AI patch proposal preview");
  console.log(`LLM provider: ${preview.llmProvider}`);
  console.log(`LLM model: ${preview.llmModel}`);
  console.log(`Embedding provider: ${preview.embeddingProvider}`);
  console.log(`Embedding model: ${preview.embeddingModel}`);
  console.log(`Embedding dimensions: ${preview.embeddingDimensions}`);
  console.log(`Top K: ${preview.topK}`);
  console.log(`Min similarity threshold: ${preview.minSimilarity}`);
  console.log(`Retrieved tasks: ${preview.retrievedTasks.length}`);

  for (const [index, task] of preview.retrievedTasks.entries()) {
    console.log(`${index + 1}. ${task.taskText}`);
    console.log(`   ID: ${task.id}`);
    console.log(`   Section: ${task.sectionTitle}`);
    console.log(`   Source: ${task.sourceFile}:${task.lineStart}`);
    console.log(`   Similarity: ${task.similarity.toFixed(4)}`);
  }

  if (!preview.proposal) {
    console.log(preview.message);
    console.log("Preview only. No Markdown files changed.");
    process.exit(0);
  }

  console.log(`Summary: ${preview.proposal.summary}`);
  console.log(`Complete tasks: ${formatIds(preview.proposal.completeTaskIds)}`);
  console.log(`Keep open tasks: ${formatIds(preview.proposal.keepOpenTaskIds)}`);
  console.log("Create tasks:");
  for (const task of preview.proposal.createTasks) {
    console.log(`- ${task.text}`);
    console.log(`  Section: ${task.sectionTitle}`);
    console.log(`  Parent: ${task.parentTaskId ?? "none"}`);
    console.log(`  Reason: ${task.reason}`);
  }
  if (preview.proposal.createTasks.length === 0) {
    console.log("- none");
  }
  console.log(`Confidence: ${preview.proposal.confidence}`);
  console.log(`Warnings: ${preview.proposal.warnings.length === 0 ? "none" : preview.proposal.warnings.join("; ")}`);
  console.log("Retrieved sources:");
  printSources(preview.sources);
  console.log("Sources explicitly referenced by model:");
  printSources(preview.evidenceUsedByModel);
  console.log("Preview only. No Markdown files changed.");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Proposal preview failed: ${message}`);
  process.exitCode = 1;
} finally {
  if (repository) {
    await repository.close();
  }
}

function parseArgs(args: string[]): ProposeCliOptions {
  let note = "";
  let topK: number | undefined;
  let minSimilarity: number | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];

    if (arg === "--note") {
      note = requireValue(arg, next);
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

  if (!note.trim()) {
    throw new Error("--note is required");
  }

  if (topK !== undefined && (!Number.isInteger(topK) || topK <= 0)) {
    throw new Error("--top-k must be a positive integer");
  }

  if (minSimilarity !== undefined && Number.isNaN(minSimilarity)) {
    throw new Error("--min-similarity must be a number");
  }

  return { note, topK, minSimilarity };
}

function requireValue(flag: string, value: string | undefined): string {
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} requires a value`);
  }

  return value;
}

function formatIds(ids: string[]): string {
  return ids.length === 0 ? "none" : ids.join(", ");
}

function printSources(sources: Array<{
  id: string;
  taskText: string;
  sectionTitle: string;
  sourceFile: string;
  lineStart: number;
  similarity: number;
}>): void {
  if (sources.length === 0) {
    console.log("- none");
    return;
  }

  for (const source of sources) {
    console.log(`- ${source.taskText}`);
    console.log(`  ID: ${source.id}`);
    console.log(`  Section: ${source.sectionTitle}`);
    console.log(`  Source: ${source.sourceFile}:${source.lineStart}`);
    console.log(`  Similarity: ${source.similarity.toFixed(4)}`);
  }
}
