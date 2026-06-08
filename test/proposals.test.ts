import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeEmbeddingProvider } from "../src/embeddings.js";
import type { SearchableTaskChunk, TaskChunkSearchRepository } from "../src/indexing/types.js";
import { FakeProposalLlmProvider, OllamaProposalLlmProvider } from "../src/proposals/llm-providers.js";
import { applyStoredProposal, hashMarkdown } from "../src/proposals/proposal-apply.js";
import { createPatchProposal } from "../src/proposals/proposal-service.js";
import { ProposalStore } from "../src/proposals/proposal-store.js";
import type { ProposalLlmInput, ProposalLlmProvider } from "../src/proposals/types.js";

test("FakeProposalLlmProvider is deterministic", async () => {
  const provider = new FakeProposalLlmProvider();
  const input = { workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] };

  assert.deepEqual(await provider.generateProposal(input), await provider.generateProposal(input));
});

test("OllamaProposalLlmProvider posts /api/chat with structured output controls", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestBody: any;

  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      message: {
        content: JSON.stringify(validProposal("chunk-1"))
      }
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider({
      baseUrl: "http://localhost:11434/",
      model: "qwen3.5:4b",
      numPredict: 1234
    });
    const proposal = await provider.generateProposal({
      workNote: "Implemented semantic search",
      retrievedTasks: [chunk("chunk-1", 0.9)]
    });

    assert.equal(requestUrl, "http://localhost:11434/api/chat");
    assert.equal(requestBody.model, "qwen3.5:4b");
    assert.equal(requestBody.stream, false);
    assert.equal(requestBody.think, false);
    assert.equal(requestBody.options.num_predict, 1234);
    assert.equal(requestBody.format.type, "object");
    assert.equal(requestBody.messages.length, 2);
    assert.match(requestBody.messages[0].content, /Return only one JSON object/);
    assert.match(requestBody.messages[0].content, /Do not use Markdown fences/);
    assert.match(requestBody.messages[0].content, /Fill all required fields/);
    assert.match(requestBody.messages[0].content, /confidence field must be exactly one of these strings/);
    assert.match(requestBody.messages[0].content, /Never return numeric confidence values/);
    assert.match(requestBody.messages[0].content, /Use only allowed retrieved chunk ids/);
    assert.match(requestBody.messages[0].content, /Implemented semantic search\. AI proposals are not implemented yet/);
    assert.match(requestBody.messages[0].content, /Expected completeTaskIds: \["task-1"\]/);
    assert.match(requestBody.messages[0].content, /Worked on authorization/);
    assert.deepEqual(proposal.completeTaskIds, ["chunk-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider parses valid JSON", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    message: { content: JSON.stringify(validProposal("chunk-1")) }
  }), { status: 200 })) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    const proposal = await provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] });
    assert.deepEqual(proposal.completeTaskIds, ["chunk-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider retries empty content", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({
      message: { content: calls === 1 ? "" : JSON.stringify(validProposal("chunk-1")) }
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    const proposal = await provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] });
    assert.equal(calls, 2);
    assert.deepEqual(proposal.completeTaskIds, ["chunk-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider retries truncated JSON", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({
      done_reason: calls === 1 ? "length" : "stop",
      message: {
        content: calls === 1 ? "{\"summary\":" : JSON.stringify(validProposal("chunk-1"))
      }
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    const proposal = await provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] });
    assert.equal(calls, 2);
    assert.deepEqual(proposal.completeTaskIds, ["chunk-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider accepts valid JSON after repair retry", async () => {
  const originalFetch = globalThis.fetch;
  const requestBodies: any[] = [];
  globalThis.fetch = (async (_input, init) => {
    requestBodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({
      message: {
        content: requestBodies.length === 1 ? "not-json" : JSON.stringify(validProposal("chunk-1"))
      }
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    const proposal = await provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] });
    assert.equal(requestBodies.length, 2);
    assert.match(requestBodies[1].messages[1].content, /Return only corrected JSON/);
    assert.match(requestBodies[1].messages[1].content, /AI proposal response was not valid JSON/);
    assert.deepEqual(proposal.completeTaskIds, ["chunk-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider rejects second invalid JSON with diagnostics", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    model: "qwen3.5:4b",
    done_reason: "stop",
    message: {
      content: "not-json",
      thinking: "hidden reasoning"
    }
  }), { status: 200 })) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    await assert.rejects(
      () => provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] }),
      /Ollama returned invalid AI proposal JSON after retry: .*contentLength=8.*hasThinkingField=true/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider reports incomplete JSON after retry", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    model: "qwen3.5:4b",
    done_reason: "length",
    message: { content: "{\"summary\":" }
  }), { status: 200 })) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    await assert.rejects(
      () => provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] }),
      /Ollama returned incomplete JSON\. Increase LLM_NUM_PREDICT or simplify the proposal context.*done_reason=length/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider reports unavailable endpoint", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider();
    await assert.rejects(
      () => provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] }),
      /Could not connect to Ollama/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OllamaProposalLlmProvider reports missing model", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("model not found", { status: 404 })) as typeof fetch;

  try {
    const provider = new OllamaProposalLlmProvider({ model: "qwen3.5:4b" });
    await assert.rejects(
      () => provider.generateProposal({ workNote: "work", retrievedTasks: [chunk("chunk-1", 0.9)] }),
      /ollama pull qwen3.5:4b/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proposal service rejects unknown task ids", async () => {
  const repository = new ControlledSearchRepository([chunk("chunk-1", 0.9)]);
  const llmProvider = new StaticProposalProvider(validProposal("missing"));

  await assert.rejects(
    () => createPatchProposal({
      workNote: "Implemented work",
      topK: 1,
      minSimilarity: 0.3,
      embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
      searchRepository: repository,
      llmProvider
    }),
    /unknown retrieved chunk id/
  );
});

test("proposal service rejects empty workNote", async () => {
  await assert.rejects(
    () => createPatchProposal({
      workNote: "  ",
      embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
      searchRepository: new ControlledSearchRepository([]),
      llmProvider: new StaticProposalProvider(validProposal("chunk-1"))
    }),
    /workNote is required/
  );
});

test("proposal service does not call LLM when there are no relevant tasks", async () => {
  const llmProvider = new CountingProposalProvider(validProposal("chunk-1"));
  const result = await createPatchProposal({
    workNote: "unrelated note",
    topK: 1,
    minSimilarity: 0.9,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([chunk("chunk-1", 0.2)]),
    llmProvider
  });

  assert.equal(llmProvider.calls, 0);
  assert.equal(result.proposal, null);
  assert.equal(result.message, "No sufficiently relevant tasks found.");
});

test("proposal service passes only retrieved tasks to LLM", async () => {
  const llmProvider = new RecordingProposalProvider(validProposal("chunk-1"));
  await createPatchProposal({
    workNote: "Implemented semantic search",
    topK: 1,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([chunk("chunk-1", 0.9), chunk("chunk-2", 0.8)]),
    llmProvider
  });

  assert.deepEqual(llmProvider.lastInput?.retrievedTasks.map((task) => task.id), ["chunk-1"]);
});

test("proposal service calibrates explicit completion", async () => {
  const result = await createPatchProposal({
    workNote: "Implemented semantic search",
    topK: 2,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("semantic-search", "Add semantic search later", 0.9),
      chunkWithText("ai-proposals", "Add AI proposal flow later", 0.8)
    ]),
    llmProvider: new StaticProposalProvider({
      ...validProposal("semantic-search"),
      completeTaskIds: [],
      keepOpenTaskIds: ["semantic-search", "ai-proposals"],
      sourceChunkIds: []
    })
  });

  assert.deepEqual(result.proposal?.completeTaskIds, ["semantic-search"]);
  assert.equal(result.proposal?.keepOpenTaskIds.includes("semantic-search"), false);
});

test("proposal service keeps explicit pending task open", async () => {
  const result = await createPatchProposal({
    workNote: "Implemented semantic search. AI proposals are not implemented yet.",
    topK: 2,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("semantic-search", "Add semantic search later", 0.9),
      chunkWithText("ai-proposals", "Add AI proposal flow later", 0.8)
    ]),
    llmProvider: new StaticProposalProvider({
      ...validProposal("semantic-search"),
      completeTaskIds: [],
      keepOpenTaskIds: [],
      sourceChunkIds: []
    })
  });

  assert.deepEqual(result.proposal?.completeTaskIds, ["semantic-search"]);
  assert.equal(result.proposal?.keepOpenTaskIds.includes("ai-proposals"), true);
});

test("proposal service keeps vague notes open", async () => {
  const result = await createPatchProposal({
    workNote: "Worked on authorization.",
    topK: 2,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("login", "Add login form", 0.9),
      chunkWithText("logout", "Add logout", 0.8)
    ]),
    llmProvider: new StaticProposalProvider({
      ...validProposal("login"),
      completeTaskIds: [],
      keepOpenTaskIds: [],
      sourceChunkIds: []
    })
  });

  assert.deepEqual(result.proposal?.completeTaskIds, []);
  assert.deepEqual(result.proposal?.keepOpenTaskIds, ["login", "logout"]);
});

test("proposal service does not close neighboring similar tasks without explicit evidence", async () => {
  const result = await createPatchProposal({
    workNote: "Implemented semantic search",
    topK: 2,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("semantic-search", "Add semantic search later", 0.9),
      chunkWithText("ai-proposals", "Add AI proposal flow later", 0.8)
    ]),
    llmProvider: new StaticProposalProvider({
      ...validProposal("semantic-search"),
      completeTaskIds: [],
      keepOpenTaskIds: [],
      sourceChunkIds: []
    })
  });

  assert.deepEqual(result.proposal?.completeTaskIds, ["semantic-search"]);
  assert.equal(result.proposal?.completeTaskIds.includes("ai-proposals"), false);
  assert.equal(result.proposal?.keepOpenTaskIds.includes("ai-proposals"), true);
});

test("proposal service does not pass results below minSimilarity to LLM", async () => {
  const llmProvider = new RecordingProposalProvider(validProposal("strong"));
  await createPatchProposal({
    workNote: "Implemented semantic search",
    topK: 2,
    minSimilarity: 0.5,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("strong", "Add semantic search later", 0.9),
      chunkWithText("weak", "Add unrelated task", 0.49)
    ]),
    llmProvider
  });

  assert.deepEqual(llmProvider.lastInput?.retrievedTasks.map((task) => task.id), ["strong"]);
});

test("proposal service returns retrieved sources even when model sourceChunkIds is empty", async () => {
  const result = await createPatchProposal({
    workNote: "Implemented semantic search",
    topK: 1,
    minSimilarity: 0.3,
    embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
    searchRepository: new ControlledSearchRepository([
      chunkWithText("semantic-search", "Add semantic search later", 0.9)
    ]),
    llmProvider: new StaticProposalProvider({
      ...validProposal("semantic-search"),
      completeTaskIds: [],
      keepOpenTaskIds: [],
      sourceChunkIds: []
    })
  });

  assert.equal(result.sources.length, 1);
  assert.equal(result.evidenceUsedByModel.length, 0);
  assert.deepEqual(Object.keys(result.sources[0]).sort(), [
    "completed",
    "id",
    "lineStart",
    "sectionTitle",
    "similarity",
    "sourceFile",
    "taskPath",
    "taskText"
  ].sort());
  assert.equal(result.sources[0].id, "semantic-search");
  assert.equal(result.sources[0].taskText, "Add semantic search later");
  assert.equal(result.sources[0].sectionTitle, "Section");
  assert.equal(result.sources[0].sourceFile, "PROJECT_PLAN.md");
  assert.equal(result.sources[0].lineStart, 1);
  assert.equal(result.sources[0].similarity, 0.9);
});

test("proposal preview does not change Markdown files", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-proposal-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const archivePath = join(root, "PROJECT_ARCHIVE.md");
  const planMarkdown = "# Project\n\n- [ ] Keep open\n";
  const archiveMarkdown = "# Project Archive\n";
  await writeFile(planPath, planMarkdown, "utf8");
  await writeFile(archivePath, archiveMarkdown, "utf8");

  try {
    await createPatchProposal({
      workNote: "Implemented work",
      topK: 1,
      minSimilarity: 0.3,
      embeddingProvider: new FakeEmbeddingProvider({ dimensions: 3 }),
      searchRepository: new ControlledSearchRepository([chunk("chunk-1", 0.9)]),
      llmProvider: new StaticProposalProvider(validProposal("chunk-1"))
    });

    assert.equal(await readFile(planPath, "utf8"), planMarkdown);
    assert.equal(await readFile(archivePath, "utf8"), archiveMarkdown);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("ProposalStore creates ids, expires proposals, and blocks repeated apply", async () => {
  let now = 1000;
  const store = new ProposalStore({ ttlMs: 10, now: () => now });
  const stored = store.create({
    workNote: "Implemented semantic search",
    preview: previewFor(validProposal("chunk-1"), [chunk("chunk-1", 0.9)]),
    planHash: "hash"
  });

  assert.ok(stored.id);
  assert.equal(store.get(stored.id).id, stored.id);
  store.markApplied(stored.id);
  assert.throws(() => store.get(stored.id), /already been applied/);

  const expiring = store.create({
    workNote: "Implemented semantic search",
    preview: previewFor(validProposal("chunk-1"), [chunk("chunk-1", 0.9)]),
    planHash: "hash"
  });
  now = 2000;
  assert.throws(() => store.get(expiring.id), /Proposal expired/);
});

test("applyStoredProposal rejects unknown proposal id and invalid selections", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  await writeFile(planPath, "# Project\n\n## Section\n\n- [ ] Add semantic search later\n", "utf8");

  try {
    const store = new ProposalStore();
    const markdown = await readFile(planPath, "utf8");
    const stored = store.create({
      workNote: "Implemented semantic search",
      preview: previewFor(validProposal("chunk-1"), [chunkWithText("chunk-1", "Add semantic search later", 0.9)]),
      planHash: hashMarkdown(markdown)
    });

    await assert.rejects(() => applyStoredProposal({
      proposalId: "missing",
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => summary()
    }), /Unknown proposalId/);

    await assert.rejects(() => applyStoredProposal({
      proposalId: stored.id,
      selectedCompleteTaskIds: ["not-approved"],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => summary()
    }), /unknown or unapproved task id/);

    await assert.rejects(() => applyStoredProposal({
      proposalId: stored.id,
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [99],
      planPath,
      store,
      reindex: async () => summary()
    }), /unknown create task index/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applyStoredProposal no-op selection does not change file or create backup", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const markdown = "# Project\n\n## Section\n\n- [ ] Add semantic search later\n";
  await writeFile(planPath, markdown, "utf8");

  try {
    const { store, proposalId } = storeForPlan(markdown, validProposal("chunk-1"), [chunkWithText("chunk-1", "Add semantic search later", 0.9)]);
    const stored = store.get(proposalId);
    const result = await applyStoredProposal({
      proposalId: stored.id,
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => {
        throw new Error("should not reindex");
      }
    });

    assert.equal(result.changed, false);
    assert.equal(await readFile(planPath, "utf8"), markdown);
    await assert.rejects(() => stat(`${planPath}.bak`), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applyStoredProposal blocks stale preview without backup", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const markdown = "# Project\n\n## Section\n\n- [ ] Add semantic search later\n";
  await writeFile(planPath, markdown, "utf8");

  try {
    const { store, proposalId } = storeForPlan(markdown, validProposal("chunk-1"), [chunkWithText("chunk-1", "Add semantic search later", 0.9)]);
    await writeFile(planPath, markdown.replace("later", "now"), "utf8");

    await assert.rejects(() => applyStoredProposal({
      proposalId,
      selectedCompleteTaskIds: ["chunk-1"],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => summary()
    }), /PROJECT_PLAN\.md changed after preview/);
    await assert.rejects(() => stat(`${planPath}.bak`), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applyStoredProposal completes only checkbox marker and preserves archive", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const archivePath = join(root, "PROJECT_ARCHIVE.md");
  const markdown = "# Project\n\n## Section\n\n  - [ ] Add semantic search later\n- [ ] Other task\n";
  const archiveMarkdown = "# Project Archive\n";
  await writeFile(planPath, markdown, "utf8");
  await writeFile(archivePath, archiveMarkdown, "utf8");
  let reindexCalls = 0;

  try {
    const task = {
      ...chunkWithText("chunk-1", "Add semantic search later", 0.9),
      lineStart: 5
    };
    const { store, proposalId } = storeForPlan(markdown, validProposal("chunk-1"), [task]);
    const result = await applyStoredProposal({
      proposalId,
      selectedCompleteTaskIds: ["chunk-1"],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => {
        reindexCalls += 1;
        return summary({ updated: 1 });
      }
    });

    assert.equal(result.changed, true);
    assert.equal(reindexCalls, 1);
    assert.equal(result.indexingSummary?.updated, 1);
    assert.equal(await readFile(`${planPath}.bak`, "utf8"), markdown);
    assert.equal(await readFile(archivePath, "utf8"), archiveMarkdown);
    assert.equal(
      await readFile(planPath, "utf8"),
      "# Project\n\n## Section\n\n  - [x] Add semantic search later\n- [ ] Other task\n"
    );

    await assert.rejects(() => applyStoredProposal({
      proposalId,
      selectedCompleteTaskIds: ["chunk-1"],
      selectedCreateTaskIndexes: [],
      planPath,
      store,
      reindex: async () => summary()
    }), /already been applied/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applyStoredProposal creates open section-level task only in existing sections", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const markdown = "# Project\n\n## Section\n\n- [ ] Existing\n";
  await writeFile(planPath, markdown, "utf8");

  try {
    const proposal = {
      ...validProposal("chunk-1"),
      completeTaskIds: [],
      keepOpenTaskIds: ["chunk-1"],
      createTasks: [{
        sectionTitle: "Section",
        parentTaskId: null,
        text: "New follow-up task",
        reason: "Needed next"
      }],
      sourceChunkIds: []
    };
    const { store, proposalId } = storeForPlan(markdown, proposal, [chunkWithText("chunk-1", "Existing", 0.9)]);
    const result = await applyStoredProposal({
      proposalId,
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [0],
      planPath,
      store,
      reindex: async () => summary({ indexed: 1 })
    });

    assert.equal(result.appliedCreateTasks[0]?.text, "New follow-up task");
    assert.match(await readFile(planPath, "utf8"), /\n- \[ \] New follow-up task\n/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applyStoredProposal rejects missing sections and nested create tasks", async () => {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-apply-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const markdown = "# Project\n\n## Section\n\n- [ ] Existing\n";
  await writeFile(planPath, markdown, "utf8");

  try {
    const missingSection = {
      ...validProposal("chunk-1"),
      completeTaskIds: [],
      keepOpenTaskIds: ["chunk-1"],
      createTasks: [{
        sectionTitle: "Missing",
        parentTaskId: null,
        text: "New task",
        reason: "Needed"
      }],
      sourceChunkIds: []
    };
    const { store, proposalId } = storeForPlan(markdown, missingSection, [chunkWithText("chunk-1", "Existing", 0.9)]);
    await assert.rejects(() => applyStoredProposal({
      proposalId,
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [0],
      planPath,
      store,
      reindex: async () => summary()
    }), /Section not found/);

    const nestedCreate = {
      ...missingSection,
      createTasks: [{
        sectionTitle: "Section",
        parentTaskId: "chunk-1",
        text: "Nested task",
        reason: "Needed"
      }]
    };
    const { store: nestedStore, proposalId: nestedProposalId } = storeForPlan(markdown, nestedCreate, [chunkWithText("chunk-1", "Existing", 0.9)]);
    await assert.rejects(() => applyStoredProposal({
      proposalId: nestedProposalId,
      selectedCompleteTaskIds: [],
      selectedCreateTaskIndexes: [0],
      planPath,
      store: nestedStore,
      reindex: async () => summary()
    }), /Creating nested tasks from proposals is not supported/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

class ControlledSearchRepository implements TaskChunkSearchRepository {
  constructor(private readonly chunks: SearchableTaskChunk[]) {}

  async searchSimilarChunks(_projectId: string, _queryEmbedding: number[], topK: number): Promise<SearchableTaskChunk[]> {
    return this.chunks.slice(0, topK);
  }
}

class StaticProposalProvider implements ProposalLlmProvider {
  readonly name = "static";
  readonly model = "static-model";

  constructor(private readonly proposal: any) {}

  async generateProposal(_input: ProposalLlmInput): Promise<any> {
    return this.proposal;
  }
}

class CountingProposalProvider extends StaticProposalProvider {
  calls = 0;

  async generateProposal(input: ProposalLlmInput): Promise<any> {
    this.calls += 1;
    return super.generateProposal(input);
  }
}

class RecordingProposalProvider extends StaticProposalProvider {
  lastInput: ProposalLlmInput | undefined;

  async generateProposal(input: ProposalLlmInput): Promise<any> {
    this.lastInput = input;
    return super.generateProposal(input);
  }
}

function validProposal(id: string) {
  return {
    summary: "A read-only preview.",
    completeTaskIds: [id],
    keepOpenTaskIds: [],
    createTasks: [],
    confidence: "medium",
    warnings: [],
    sourceChunkIds: [id]
  };
}

function previewFor(proposal: any, retrievedTasks: SearchableTaskChunk[]) {
  return {
    proposal,
    retrievedTasks,
    sources: retrievedTasks,
    evidenceUsedByModel: retrievedTasks.filter((task) => proposal.sourceChunkIds.includes(task.id)),
    topK: retrievedTasks.length,
    minSimilarity: 0.3,
    message: "Proposal preview generated. Preview only. No Markdown files changed.",
    warnings: [],
    embeddingProvider: "fake",
    embeddingModel: "fake",
    embeddingDimensions: 3,
    llmProvider: "fake",
    llmModel: "fake"
  };
}

function storeForPlan(markdown: string, proposal: any, retrievedTasks: SearchableTaskChunk[]): {
  store: ProposalStore;
  proposalId: string;
} {
  const store = new ProposalStore();
  const stored = store.create({
    workNote: "Implemented semantic search",
    preview: previewFor(proposal, retrievedTasks),
    planHash: hashMarkdown(markdown)
  });

  return {
    store,
    proposalId: stored.id
  };
}

function summary(overrides: Partial<{
  indexed: number;
  updated: number;
  removed: number;
  unchanged: number;
}> = {}) {
  return {
    indexed: overrides.indexed ?? 0,
    updated: overrides.updated ?? 0,
    removed: overrides.removed ?? 0,
    unchanged: overrides.unchanged ?? 0,
    provider: "fake",
    model: "fake",
    dimensions: 3
  };
}

function chunkWithText(id: string, taskText: string, similarity: number): SearchableTaskChunk {
  return {
    ...chunk(id, similarity),
    taskText,
    taskPath: `Project > ${taskText}`
  };
}

function chunk(id: string, similarity: number): SearchableTaskChunk {
  return {
    id,
    taskText: `Task ${id}`,
    taskPath: `Project > Task ${id}`,
    sectionTitle: "Section",
    sourceFile: "PROJECT_PLAN.md",
    lineStart: 1,
    completed: false,
    similarity
  };
}
