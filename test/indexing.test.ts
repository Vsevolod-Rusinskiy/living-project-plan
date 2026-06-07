import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createEmbeddingProvider, FakeEmbeddingProvider, OllamaEmbeddingProvider, OpenAIEmbeddingProvider } from "../src/embeddings.js";
import { indexProjectPlan } from "../src/indexing/index-service.js";
import { MemoryTaskChunkRepository } from "../src/indexing/memory-repository.js";
import { searchRelatedTasks } from "../src/search/search-service.js";

test("FakeEmbeddingProvider is deterministic", async () => {
  const provider = new FakeEmbeddingProvider({ dimensions: 8 });
  const first = await provider.embed(["same text"]);
  const second = await provider.embed(["same text"]);

  assert.deepEqual(first, second);
});

test("same texts produce same embeddings", async () => {
  const provider = new FakeEmbeddingProvider({ dimensions: 8 });
  const embeddings = await provider.embed(["task", "task"]);

  assert.deepEqual(embeddings[0], embeddings[1]);
});

test("different texts produce embeddings with the same dimensions", async () => {
  const provider = new FakeEmbeddingProvider({ dimensions: 12 });
  const embeddings = await provider.embed(["task one", "task two"]);

  assert.equal(embeddings[0]!.length, 12);
  assert.equal(embeddings[1]!.length, 12);
});

test("FakeEmbeddingProvider returns configured EMBEDDING_DIMENSIONS", async () => {
  const provider = new FakeEmbeddingProvider({
    model: "text-embedding-3-small",
    dimensions: 256
  });
  const embeddings = await provider.embed(["dimension check"]);

  assert.equal(embeddings[0]!.length, 256);
});

test("OpenAIEmbeddingProvider requires an API key", () => {
  assert.throws(
    () => new OpenAIEmbeddingProvider({ apiKey: "", model: "text-embedding-3-small", dimensions: 256 }),
    /OPENAI_API_KEY is required/
  );
});

test("OpenAIEmbeddingProvider sends configured dimensions without chat API", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: unknown;
  let requestUrl = "";

  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      data: [{ embedding: [0.1, 0.2, 0.3] }]
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OpenAIEmbeddingProvider({
      apiKey: "test-key",
      model: "text-embedding-3-small",
      dimensions: 3
    });
    const embeddings = await provider.embed(["semantic search"]);

    assert.equal(requestUrl, "https://api.openai.com/v1/embeddings");
    assert.deepEqual(requestBody, {
      model: "text-embedding-3-small",
      input: ["semantic search"],
      dimensions: 3
    });
    assert.deepEqual(embeddings, [[0.1, 0.2, 0.3]]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaEmbeddingProvider sends batch request to /api/embed", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: unknown;
  let requestUrl = "";

  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      embeddings: [
        [0.1, 0.2, 0.3],
        [0.4, 0.5, 0.6]
      ]
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OllamaEmbeddingProvider({
      baseUrl: "http://localhost:11434/",
      model: "nomic-embed-text-v2-moe",
      dimensions: 3
    });
    const embeddings = await provider.embed(["first task", "second task"]);

    assert.equal(requestUrl, "http://localhost:11434/api/embed");
    assert.deepEqual(requestBody, {
      model: "nomic-embed-text-v2-moe",
      input: ["first task", "second task"]
    });
    assert.deepEqual(embeddings, [
      [0.1, 0.2, 0.3],
      [0.4, 0.5, 0.6]
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaEmbeddingProvider reports unavailable endpoint clearly", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;

  try {
    const provider = new OllamaEmbeddingProvider({ dimensions: 3 });

    await assert.rejects(
      () => provider.embed(["task"]),
      /Could not connect to Ollama/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaEmbeddingProvider reports missing model clearly", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => new Response("model not found, try pulling it first", { status: 404 })) as typeof fetch;

  try {
    const provider = new OllamaEmbeddingProvider({
      model: "nomic-embed-text-v2-moe",
      dimensions: 3
    });

    await assert.rejects(
      () => provider.embed(["task"]),
      /ollama pull nomic-embed-text-v2-moe/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaEmbeddingProvider reports dimension mismatch clearly", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => new Response(JSON.stringify({
    embeddings: [[0.1, 0.2]]
  }), { status: 200 })) as typeof fetch;

  try {
    const provider = new OllamaEmbeddingProvider({ dimensions: 3 });

    await assert.rejects(
      () => provider.embed(["task"]),
      /dimension mismatch/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider factory selects ollama", () => {
  const provider = createEmbeddingProvider(loadConfig({
    EMBEDDING_PROVIDER: "ollama",
    EMBEDDING_MODEL: "nomic-embed-text-v2-moe",
    EMBEDDING_DIMENSIONS: "256",
    OLLAMA_BASE_URL: "http://localhost:11434"
  }));

  assert.equal(provider.name, "ollama");
  assert.equal(provider.model, "nomic-embed-text-v2-moe");
  assert.equal(provider.dimensions, 256);
});

test("indexing and search work with 256-dimensional fake embeddings", async () => {
  const workspace = await createWorkspace(`# Project

## Search

- [ ] Implement semantic retrieval
- [x] Add parser tests
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const provider = new FakeEmbeddingProvider({
      model: "text-embedding-3-small",
      dimensions: 256
    });

    const summary = await indexProjectPlan({
      planPath: workspace.planPath,
      repository,
      embeddingProvider: provider
    });
    const search = await searchRelatedTasks({
      query: "semantic retrieval",
      topK: 1,
      minSimilarity: -1,
      embeddingProvider: provider,
      repository
    });

    assert.equal(summary.dimensions, 256);
    assert.equal(search.dimensions, 256);
    assert.equal(search.results.length, 1);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("indexing updates chunks when embedding settings change", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [ ] Stable task text
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const firstProvider = new FakeEmbeddingProvider({
      model: "text-embedding-3-small",
      dimensions: 256
    });
    const secondProvider = new FakeEmbeddingProvider({
      model: "text-embedding-3-small",
      dimensions: 128
    });

    await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: firstProvider });
    const summary = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: secondProvider });

    assert.equal(summary.indexed, 0);
    assert.equal(summary.updated, 1);
    assert.equal(summary.dimensions, 128);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("indexing creates chunks and avoids duplicates on repeat", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
- [ ] Open
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const provider = new FakeEmbeddingProvider({ dimensions: 8 });
    const first = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });
    const second = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });

    assert.equal(first.indexed, 2);
    assert.equal(first.updated, 0);
    assert.equal(first.removed, 0);
    assert.equal(first.unchanged, 0);
    assert.equal(second.indexed, 0);
    assert.equal(second.unchanged, 2);
    assert.equal(repository.count(), 2);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("indexing updates changed chunks", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [ ] Old title
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const provider = new FakeEmbeddingProvider({ dimensions: 8 });

    await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });
    await writeFile(workspace.planPath, `# Project

## Section

- [ ] New title
`, "utf8");

    const summary = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });

    assert.equal(summary.indexed, 0);
    assert.equal(summary.updated, 1);
    assert.equal(summary.unchanged, 0);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("indexing removes stale chunks", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [ ] Keep
- [ ] Remove
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const provider = new FakeEmbeddingProvider({ dimensions: 8 });

    await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });
    await writeFile(workspace.planPath, `# Project

## Section

- [ ] Keep
`, "utf8");

    const summary = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });

    assert.equal(summary.removed, 1);
    assert.equal(repository.count(), 1);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("indexing does not index empty sections", async () => {
  const workspace = await createWorkspace(`# Project

## Empty
`);

  try {
    const repository = new MemoryTaskChunkRepository();
    const provider = new FakeEmbeddingProvider({ dimensions: 8 });
    const summary = await indexProjectPlan({ planPath: workspace.planPath, repository, embeddingProvider: provider });

    assert.equal(summary.indexed, 0);
    assert.equal(repository.count(), 0);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

async function createWorkspace(planMarkdown: string): Promise<{ root: string; planPath: string }> {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-index-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  await writeFile(planPath, planMarkdown, "utf8");
  return { root, planPath };
}
