import { existsSync, readFileSync } from "node:fs";

export type EmbeddingProviderName = "fake" | "openai" | "ollama";
export type LlmProviderName = "fake" | "ollama";

export interface AppConfig {
  databaseUrl: string;
  embeddingProvider: EmbeddingProviderName;
  embeddingModel: string;
  embeddingDimensions: number;
  llmProvider: LlmProviderName;
  llmModel: string;
  llmNumPredict: number;
  retrievalTopK: number;
  retrievalMinSimilarity: number;
  ollamaBaseUrl: string;
  openAiApiKey?: string;
}

const defaultDatabaseUrl = "postgres://living_project_plan:living_project_plan@localhost:5433/living_project_plan";
const defaultEmbeddingModel = "text-embedding-3-small";
const defaultEmbeddingDimensions = 256;
const defaultLlmModel = "qwen3.5:4b";
const defaultLlmNumPredict = 2048;
const defaultRetrievalTopK = 5;
const defaultRetrievalMinSimilarity = 0.3;
const defaultOllamaBaseUrl = "http://localhost:11434";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const mergedEnv = {
    ...readDotEnvFile(".env"),
    ...env
  };
  const embeddingProvider = parseEmbeddingProvider(mergedEnv.EMBEDDING_PROVIDER);
  const llmProvider = parseLlmProvider(mergedEnv.LLM_PROVIDER);

  return {
    databaseUrl: mergedEnv.DATABASE_URL ?? defaultDatabaseUrl,
    embeddingProvider,
    embeddingModel: mergedEnv.EMBEDDING_MODEL ?? defaultEmbeddingModel,
    embeddingDimensions: parseEmbeddingDimensions(mergedEnv.EMBEDDING_DIMENSIONS),
    llmProvider,
    llmModel: mergedEnv.LLM_MODEL ?? defaultLlmModel,
    llmNumPredict: parsePositiveInteger(mergedEnv.LLM_NUM_PREDICT, defaultLlmNumPredict, "LLM_NUM_PREDICT"),
    retrievalTopK: parsePositiveInteger(mergedEnv.RETRIEVAL_TOP_K, defaultRetrievalTopK, "RETRIEVAL_TOP_K"),
    retrievalMinSimilarity: parseNumber(mergedEnv.RETRIEVAL_MIN_SIMILARITY, defaultRetrievalMinSimilarity, "RETRIEVAL_MIN_SIMILARITY"),
    ollamaBaseUrl: mergedEnv.OLLAMA_BASE_URL ?? defaultOllamaBaseUrl,
    openAiApiKey: mergedEnv.OPENAI_API_KEY
  };
}

function readDotEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) {
    return {};
  }

  const values: Record<string, string> = {};

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();
    values[key] = value;
  }

  return values;
}

function parseEmbeddingProvider(value: string | undefined): EmbeddingProviderName {
  if (value === undefined || value === "") {
    return "fake";
  }

  if (value === "fake" || value === "openai" || value === "ollama") {
    return value;
  }

  throw new Error("EMBEDDING_PROVIDER must be 'fake', 'openai', or 'ollama'");
}

function parseLlmProvider(value: string | undefined): LlmProviderName {
  if (value === undefined || value === "") {
    return "fake";
  }

  if (value === "fake" || value === "ollama") {
    return value;
  }

  throw new Error("LLM_PROVIDER must be 'fake' or 'ollama'");
}

function parseEmbeddingDimensions(value: string | undefined): number {
  if (value === undefined || value === "") {
    return defaultEmbeddingDimensions;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("EMBEDDING_DIMENSIONS must be a positive integer");
  }

  return parsed;
}

function parsePositiveInteger(value: string | undefined, fallback: number, fieldName: string): number {
  if (value === undefined || value === "") {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${fieldName} must be a positive integer`);
  }

  return parsed;
}

function parseNumber(value: string | undefined, fallback: number, fieldName: string): number {
  if (value === undefined || value === "") {
    return fallback;
  }

  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new Error(`${fieldName} must be a number`);
  }

  return parsed;
}
