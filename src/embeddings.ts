import { createHash } from "node:crypto";
import type { AppConfig } from "./config.js";

export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly name = "fake";
  readonly model: string;
  readonly dimensions: number;

  constructor(options: { model?: string; dimensions?: number } = {}) {
    this.model = options.model ?? "text-embedding-3-small";
    this.dimensions = options.dimensions ?? 256;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => deterministicVector(`${this.model}:${text}`, this.dimensions));
  }
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly name = "openai";
  readonly model: string;
  readonly dimensions: number;
  private readonly apiKey: string;

  constructor(options: { apiKey?: string; model?: string; dimensions?: number }) {
    if (!options.apiKey) {
      throw new Error("OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai");
    }

    this.apiKey = options.apiKey;
    this.model = options.model ?? "text-embedding-3-small";
    this.dimensions = options.dimensions ?? 256;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
        dimensions: this.dimensions
      })
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`OpenAI embeddings request failed: ${response.status} ${body}`);
    }

    const payload = await response.json() as {
      data?: Array<{ embedding?: number[] }>;
    };

    const embeddings = payload.data?.map((item) => item.embedding ?? []) ?? [];
    if (embeddings.length !== texts.length) {
      throw new Error("OpenAI embeddings response length did not match input length");
    }

    return embeddings;
  }
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = "ollama";
  readonly model: string;
  readonly dimensions: number;
  private readonly baseUrl: string;

  constructor(options: { baseUrl?: string; model?: string; dimensions?: number } = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? "http://localhost:11434");
    this.model = options.model ?? "nomic-embed-text-v2-moe";
    this.dimensions = options.dimensions ?? 256;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/embed`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: this.model,
          input: texts
        })
      });
    } catch (error) {
      throw new Error(`Could not connect to Ollama at ${this.baseUrl}. Is Ollama running? Start Ollama and make sure OLLAMA_BASE_URL is correct. ${formatError(error)}`);
    }

    if (!response.ok) {
      const body = await response.text();
      if (response.status === 404 || body.toLowerCase().includes("not found") || body.toLowerCase().includes("pull")) {
        throw new Error(`Ollama model "${this.model}" is not available. Run: ollama pull ${this.model}`);
      }

      throw new Error(`Ollama embeddings request failed: ${response.status} ${body}`);
    }

    const payload = await response.json() as {
      embeddings?: number[][];
    };
    const embeddings = payload.embeddings ?? [];

    if (embeddings.length !== texts.length) {
      throw new Error("Ollama embeddings response length did not match input length");
    }

    for (const [index, embedding] of embeddings.entries()) {
      if (embedding.length !== this.dimensions) {
        throw new Error(`Ollama embedding dimension mismatch for result ${index}: expected EMBEDDING_DIMENSIONS=${this.dimensions}, got ${embedding.length}. Keep the PostgreSQL schema aligned or choose a compatible EMBEDDING_DIMENSIONS value and reindex.`);
      }
    }

    return embeddings;
  }
}

export function createEmbeddingProvider(config: AppConfig): EmbeddingProvider {
  if (config.embeddingProvider === "openai") {
    return new OpenAIEmbeddingProvider({
      apiKey: config.openAiApiKey,
      model: config.embeddingModel,
      dimensions: config.embeddingDimensions
    });
  }

  if (config.embeddingProvider === "ollama") {
    return new OllamaEmbeddingProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.embeddingModel,
      dimensions: config.embeddingDimensions
    });
  }

  return new FakeEmbeddingProvider({
    model: config.embeddingModel,
    dimensions: config.embeddingDimensions
  });
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function deterministicVector(seed: string, dimensions: number): number[] {
  const values: number[] = [];
  let counter = 0;

  while (values.length < dimensions) {
    const hash = createHash("sha256").update(`${seed}:${counter}`).digest();
    for (const byte of hash) {
      values.push((byte / 255) * 2 - 1);
      if (values.length === dimensions) {
        break;
      }
    }
    counter += 1;
  }

  return values;
}
