import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyArchive,
  parseApplyProposalRequest,
  parseProposalRequest,
  parseSearchRequest,
  previewArchive,
  readProjectState,
  runApplyProposalHandler,
  runIndexHandler,
  runProposalHandler,
  runSearchHandler
} from "../src/web/app.js";

test("GET /api/plan returns project structure", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
- [ ] Open
`);

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.projectTitle, "Project");
    assert.equal(plan.progressPercent, 50);
    assert.equal(plan.progressBar, "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
    assert.equal(plan.archivedCompletedTaskCount, 0);
    assert.equal(plan.sections[0].sections[0].title, "Section");
    assert.equal(plan.sections[0].sections[0].tasks[0].lineStart, 5);
    assert.equal(plan.sections[0].sections[0].tasks[0].status, "completed");
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("GET /api/plan includes archive when it exists", async () => {
  const workspace = await createWorkspace(
    `# Project

## Section

- [ ] Open
`,
    `# Project Archive

## Section

- [x] Archived done (archived 2026-06-06)
`
  );

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.archivedCompletedTaskCount, 1);
    assert.equal(plan.progressPercent, 50);
    assert.equal(plan.sections[0].sections[0].progressPercent, 50);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("GET /api/plan works without archive", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.archivedCompletedTaskCount, 0);
    assert.equal(plan.progressPercent, 100);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/preview does not change files", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Old done
- [x] Recent done
`);
  const before = await readFile(workspace.planPath, "utf8");

  try {
    const result = await previewArchive(workspace.planPath, workspace.archivePath, 1);
    const after = await readFile(workspace.planPath, "utf8");

    assert.equal(result.movedTasks, 1);
    assert.equal(after, before);
    assert.equal(await fileExists(workspace.archivePath), false);
    assert.equal(await fileExists(`${workspace.planPath}.bak`), false);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/apply moves tasks and updates plan state", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Old done
- [x] Recent done
- [ ] Open
`);

  try {
    const result = await applyArchive(workspace.planPath, workspace.archivePath, 1);
    const planMarkdown = await readFile(workspace.planPath, "utf8");
    const archiveMarkdown = await readFile(workspace.archivePath, "utf8");
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(result.movedTasks, 1);
    assert.match(planMarkdown, /Recent done/);
    assert.match(planMarkdown, /Open/);
    assert.doesNotMatch(planMarkdown, /Old done/);
    assert.match(archiveMarkdown, /Old done/);
    assert.equal(plan.archivedCompletedTaskCount, 1);
    assert.equal(plan.progressPercent, 67);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/apply no-op does not create backup", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);

  try {
    const result = await applyArchive(workspace.planPath, workspace.archivePath, 3);
    const planAfter = await readFile(workspace.planPath, "utf8");

    assert.equal(result.movedTasks, 0);
    assert.equal(result.changed, false);
    assert.equal(result.message, "No changes required. No files changed, no backups created.");
    assert.match(planAfter, /Done/);
    assert.equal(await fileExists(workspace.archivePath), false);
    assert.equal(await fileExists(`${workspace.planPath}.bak`), false);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/index returns summary", async () => {
  const payload = await runIndexHandler(async () => ({
      indexed: 1,
      updated: 2,
      removed: 3,
      unchanged: 4,
      provider: "fake",
      model: "text-embedding-3-small",
      dimensions: 256
    }));

  assert.deepEqual(payload, {
    indexed: 1,
    updated: 2,
    removed: 3,
    unchanged: 4,
    provider: "fake",
    model: "text-embedding-3-small",
    dimensions: 256
  });
});

test("POST /api/search returns JSON results", async () => {
  const payload = await runSearchHandler(
    async (input) => ({
      query: input.query,
      topK: input.topK,
      minSimilarity: input.minSimilarity,
      provider: "controlled",
      model: "controlled-model",
      dimensions: 3,
      results: [{
        id: "chunk-1",
        taskText: "Implement semantic search",
        taskPath: "Project > RAG > Implement semantic search",
        sectionTitle: "RAG",
        sourceFile: "PROJECT_PLAN.md",
        lineStart: 12,
        completed: false,
        similarity: 0.91
      }]
    }),
    parseSearchRequest({ query: "semantic search", topK: 5, minSimilarity: 0.2 })
  );

  assert.equal(payload.results[0].taskText, "Implement semantic search");
  assert.equal(payload.results[0].sectionTitle, "RAG");
  assert.equal(payload.results[0].sourceFile, "PROJECT_PLAN.md");
  assert.equal(payload.results[0].lineStart, 12);
  assert.equal(payload.results[0].completed, false);
  assert.equal(payload.results[0].similarity, 0.91);
});

test("POST /api/search rejects empty query", async () => {
  assert.throws(() => parseSearchRequest({ query: "   " }), /query is required/);
});

test("POST /api/proposals/preview returns JSON", async () => {
  const payload = await runProposalHandler(
    async (input) => ({
      proposal: {
        summary: `Preview for ${input.workNote}`,
        completeTaskIds: [],
        keepOpenTaskIds: ["chunk-1"],
        createTasks: [],
        confidence: "medium",
        warnings: [],
        sourceChunkIds: ["chunk-1"]
      },
      retrievedTasks: [{
        id: "chunk-1",
        taskText: "Implement semantic search",
        taskPath: "Project > RAG > Implement semantic search",
        sectionTitle: "RAG",
        sourceFile: "PROJECT_PLAN.md",
        lineStart: 12,
        completed: false,
        similarity: 0.91
      }],
      sources: [{
        id: "chunk-1",
        taskText: "Implement semantic search",
        taskPath: "Project > RAG > Implement semantic search",
        sectionTitle: "RAG",
        sourceFile: "PROJECT_PLAN.md",
        lineStart: 12,
        completed: false,
        similarity: 0.91
      }],
      evidenceUsedByModel: [],
      topK: input.topK,
      minSimilarity: input.minSimilarity,
      message: "Proposal preview generated. Preview only. No Markdown files changed.",
      warnings: [],
      embeddingProvider: "controlled",
      embeddingModel: "controlled-embedding",
      embeddingDimensions: 3,
      llmProvider: "fake",
      llmModel: "fake-proposal-v1"
    }),
    parseProposalRequest({ workNote: "Implemented semantic search", topK: 5, minSimilarity: 0.3 })
  );

  assert.equal(payload.proposal?.summary, "Preview for Implemented semantic search");
  assert.equal(payload.retrievedTasks[0].taskText, "Implement semantic search");
  assert.equal(payload.sources[0].sourceFile, "PROJECT_PLAN.md");
  assert.equal(payload.topK, 5);
  assert.equal(payload.minSimilarity, 0.3);
});

test("POST /api/proposals/preview rejects empty workNote", async () => {
  assert.throws(() => parseProposalRequest({ workNote: "   " }), /workNote is required/);
});

test("POST /api/proposals/apply works through handler", async () => {
  const payload = await runApplyProposalHandler(
    async (input) => ({
      changed: true,
      message: "Changes applied after explicit confirmation.",
      proposalId: input.proposalId,
      planPath: "PROJECT_PLAN.md",
      planBackupPath: "PROJECT_PLAN.md.bak",
      appliedCompleteTasks: input.selectedCompleteTaskIds.map((id) => ({
        id,
        taskText: "Implement semantic search",
        lineStart: 12
      })),
      appliedCreateTasks: [],
      indexingSummary: {
        indexed: 0,
        updated: 1,
        removed: 0,
        unchanged: 3,
        provider: "fake",
        model: "fake",
        dimensions: 3
      }
    }),
    parseApplyProposalRequest({
      proposalId: "proposal-1",
      selectedCompleteTaskIds: ["chunk-1"],
      selectedCreateTaskIndexes: []
    })
  );

  assert.equal(payload.changed, true);
  assert.equal(payload.proposalId, "proposal-1");
  assert.equal(payload.appliedCompleteTasks[0].id, "chunk-1");
  assert.equal(payload.indexingSummary?.updated, 1);
});

test("POST /api/proposals/apply empty selection returns no-op", async () => {
  const input = parseApplyProposalRequest({
    proposalId: "proposal-1",
    selectedCompleteTaskIds: [],
    selectedCreateTaskIndexes: []
  });

  const payload = await runApplyProposalHandler(async () => ({
    changed: false,
    message: "No changes selected. No files changed, no backups created.",
    proposalId: input.proposalId,
    planPath: "PROJECT_PLAN.md",
    appliedCompleteTasks: [],
    appliedCreateTasks: []
  }), input);

  assert.equal(payload.changed, false);
  assert.equal(payload.message, "No changes selected. No files changed, no backups created.");
});

test("POST /api/proposals/apply validates request body", () => {
  assert.throws(() => parseApplyProposalRequest({ proposalId: " " }), /proposalId is required/);
  assert.throws(() => parseApplyProposalRequest({
    proposalId: "proposal-1",
    selectedCompleteTaskIds: [1]
  }), /selectedCompleteTaskIds must be an array of strings/);
  assert.throws(() => parseApplyProposalRequest({
    proposalId: "proposal-1",
    selectedCreateTaskIndexes: ["0"]
  }), /selectedCreateTaskIndexes must be an array of integers/);
});

async function createWorkspace(planMarkdown: string, archiveMarkdown?: string): Promise<{
  root: string;
  planPath: string;
  archivePath: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-web-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const archivePath = join(root, "PROJECT_ARCHIVE.md");

  await writeFile(planPath, planMarkdown, "utf8");

  if (archiveMarkdown !== undefined) {
    await writeFile(archivePath, archiveMarkdown, "utf8");
  }

  return { root, planPath, archivePath };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }

    throw error;
  }
}
