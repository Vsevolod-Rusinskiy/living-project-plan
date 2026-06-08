import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import express, { type Request, type Response } from "express";
import { archiveCompletedTasks, type ArchiveResult } from "../archive.js";
import { applyArchivedProgress } from "../archive-progress.js";
import { loadConfig } from "../config.js";
import { createEmbeddingProvider } from "../embeddings.js";
import { PostgresTaskChunkRepository } from "../db/postgres-repository.js";
import { indexProjectPlan } from "../indexing/index-service.js";
import type { IndexSummary } from "../indexing/types.js";
import { progressBar } from "../progress.js";
import { parseProjectPlanFile } from "../parser.js";
import { applyStoredProposal, hashMarkdown, type ApplyProposalResult } from "../proposals/proposal-apply.js";
import { createProposalLlmProvider } from "../proposals/llm-providers.js";
import { createPatchProposal } from "../proposals/proposal-service.js";
import { ProposalStore } from "../proposals/proposal-store.js";
import type { PatchProposalPreview } from "../proposals/types.js";
import { defaultSearchProjectId, searchRelatedTasks, type SearchRelatedTasksResult } from "../search/search-service.js";
import type { ProjectPlan, SectionNode, TaskNode } from "../types.js";

export interface WebAppOptions {
  workspaceRoot?: string;
  planPath?: string;
  archivePath?: string;
  staticRoot?: string;
  indexHandler?: () => Promise<IndexSummary>;
  searchHandler?: (input: SearchRequest) => Promise<SearchRelatedTasksResult>;
  proposalHandler?: (input: ProposalRequest) => Promise<PatchProposalPreview>;
  applyProposalHandler?: (input: ApplyProposalRequest) => Promise<ApplyProposalResult>;
  proposalStore?: ProposalStore;
}

export interface WebPlanResponse {
  projectTitle: string;
  progressPercent: number;
  progressBar: string;
  archivedCompletedTaskCount: number;
  warnings: ProjectPlan["warnings"];
  sections: WebSectionResponse[];
}

export interface WebSectionResponse {
  id: string;
  title: string;
  level: number;
  orderIndex: number;
  lineStart: number;
  lineEnd: number;
  progressPercent: number;
  progressBar: string;
  archivedCompletedTaskCount: number;
  sections: WebSectionResponse[];
  tasks: WebTaskResponse[];
}

export interface WebTaskResponse {
  id: string;
  title: string;
  status: TaskNode["status"];
  depth: number;
  orderIndex: number;
  lineStart: number;
  lineEnd: number;
  progressPercent: number;
  progressBar: string;
  tasks: WebTaskResponse[];
}

interface ArchiveRequestBody {
  keepRecent?: unknown;
}

export interface SearchRequest {
  query: string;
  topK: number;
  minSimilarity: number;
}

interface SearchRequestBody {
  query?: unknown;
  topK?: unknown;
  minSimilarity?: unknown;
}

export interface ProposalRequest {
  workNote: string;
  topK: number;
  minSimilarity: number;
}

interface ProposalRequestBody {
  workNote?: unknown;
  topK?: unknown;
  minSimilarity?: unknown;
}

export interface ApplyProposalRequest {
  proposalId: string;
  selectedCompleteTaskIds: string[];
  selectedCreateTaskIndexes: number[];
}

interface ApplyProposalRequestBody {
  proposalId?: unknown;
  selectedCompleteTaskIds?: unknown;
  selectedCreateTaskIndexes?: unknown;
}

export function createWebApp(options: WebAppOptions = {}): express.Express {
  const workspaceRoot = resolve(options.workspaceRoot ?? "data/workspace");
  const planPath = resolve(options.planPath ?? join(workspaceRoot, "PROJECT_PLAN.md"));
  const archivePath = resolve(options.archivePath ?? join(dirname(planPath), "PROJECT_ARCHIVE.md"));
  const staticRoot = resolve(options.staticRoot ?? "public");
  const indexHandler = options.indexHandler ?? (() => runPostgresIndex(planPath));
  const searchHandler = options.searchHandler ?? ((input) => runPostgresSearch(input));
  const proposalHandler = options.proposalHandler ?? ((input) => runPostgresProposal(input));
  const proposalStore = options.proposalStore ?? new ProposalStore();
  const applyProposalHandler = options.applyProposalHandler ?? ((input) => runPostgresProposalApply(input, planPath, proposalStore));
  const proposalDefaults = loadConfig();
  const app = express();

  app.use(express.json());
  app.use(express.static(staticRoot));

  app.get("/api/plan", async (_request: Request, response: Response) => {
    try {
      response.json(await readProjectState(planPath, archivePath));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/archive/preview", async (request: Request<object, object, ArchiveRequestBody>, response: Response) => {
    try {
      const keepRecent = parseKeepRecent(request.body.keepRecent);
      response.json(await previewArchive(planPath, archivePath, keepRecent));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/archive/apply", async (request: Request<object, object, ArchiveRequestBody>, response: Response) => {
    try {
      const keepRecent = parseKeepRecent(request.body.keepRecent);
      response.json(await applyArchive(planPath, archivePath, keepRecent));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/index", async (_request: Request, response: Response) => {
    try {
      response.json(await runIndexHandler(indexHandler));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/search", async (request: Request<object, object, SearchRequestBody>, response: Response) => {
    try {
      response.json(await runSearchHandler(searchHandler, parseSearchRequest(request.body)));
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/proposals/preview", async (request: Request<object, object, ProposalRequestBody>, response: Response) => {
    try {
      const input = parseProposalRequest(request.body, {
        topK: proposalDefaults.retrievalTopK,
        minSimilarity: proposalDefaults.retrievalMinSimilarity
      });
      const planMarkdown = await readFile(planPath, "utf8");
      const preview = await runProposalHandler(proposalHandler, input);
      if (preview.proposal) {
        const stored = proposalStore.create({
          workNote: input.workNote,
          preview,
          planHash: hashMarkdown(planMarkdown)
        });
        preview.proposalId = stored.id;
      }
      response.json(preview);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/proposals/apply", async (request: Request<object, object, ApplyProposalRequestBody>, response: Response) => {
    try {
      const applyResult = await runApplyProposalHandler(applyProposalHandler, parseApplyProposalRequest(request.body));
      response.json({
        ...applyResult,
        planState: await readProjectState(planPath, archivePath)
      });
    } catch (error) {
      sendError(response, error);
    }
  });

  return app;
}

export async function runIndexHandler(indexHandler: () => Promise<IndexSummary>): Promise<IndexSummary> {
  return indexHandler();
}

export async function runSearchHandler(
  searchHandler: (input: SearchRequest) => Promise<SearchRelatedTasksResult>,
  input: SearchRequest
): Promise<SearchRelatedTasksResult> {
  return searchHandler(input);
}

export async function runProposalHandler(
  proposalHandler: (input: ProposalRequest) => Promise<PatchProposalPreview>,
  input: ProposalRequest
): Promise<PatchProposalPreview> {
  return proposalHandler(input);
}

export async function runApplyProposalHandler(
  applyProposalHandler: (input: ApplyProposalRequest) => Promise<ApplyProposalResult>,
  input: ApplyProposalRequest
): Promise<ApplyProposalResult> {
  return applyProposalHandler(input);
}

async function runPostgresIndex(planPath: string): Promise<IndexSummary> {
  const config = loadConfig();
  const provider = createEmbeddingProvider(config);
  const repository = new PostgresTaskChunkRepository(config.databaseUrl);

  try {
    await repository.connect();
    return await indexProjectPlan({
      planPath,
      repository,
      embeddingProvider: provider
    });
  } finally {
    await repository.close();
  }
}

async function runPostgresSearch(input: SearchRequest): Promise<SearchRelatedTasksResult> {
  const config = loadConfig();
  const provider = createEmbeddingProvider(config);
  const repository = new PostgresTaskChunkRepository(config.databaseUrl);

  try {
    await repository.connect();
    return await searchRelatedTasks({
      projectId: defaultSearchProjectId,
      query: input.query,
      topK: input.topK,
      minSimilarity: input.minSimilarity,
      embeddingProvider: provider,
      repository
    });
  } finally {
    await repository.close();
  }
}

async function runPostgresProposal(input: ProposalRequest): Promise<PatchProposalPreview> {
  const config = loadConfig();
  const embeddingProvider = createEmbeddingProvider(config);
  const llmProvider = createProposalLlmProvider(config);
  const repository = new PostgresTaskChunkRepository(config.databaseUrl);

  try {
    await repository.connect();
    return await createPatchProposal({
      workNote: input.workNote,
      topK: input.topK,
      minSimilarity: input.minSimilarity,
      embeddingProvider,
      searchRepository: repository,
      llmProvider
    });
  } finally {
    await repository.close();
  }
}

async function runPostgresProposalApply(input: ApplyProposalRequest, planPath: string, proposalStore: ProposalStore): Promise<ApplyProposalResult> {
  const config = loadConfig();

  return applyStoredProposal({
    proposalId: input.proposalId,
    selectedCompleteTaskIds: input.selectedCompleteTaskIds,
    selectedCreateTaskIndexes: input.selectedCreateTaskIndexes,
    planPath,
    store: proposalStore,
    reindex: async () => {
      const embeddingProvider = createEmbeddingProvider(config);
      const repository = new PostgresTaskChunkRepository(config.databaseUrl);

      try {
        await repository.connect();
        return await indexProjectPlan({
          planPath,
          repository,
          embeddingProvider
        });
      } finally {
        await repository.close();
      }
    }
  });
}

export async function readProjectState(planPath: string, archivePath: string): Promise<WebPlanResponse> {
  const plan = await parseProjectPlanFile(planPath);
  const archiveMarkdown = await readOptionalFile(archivePath);
  applyArchivedProgress(plan, archiveMarkdown);

  return serializePlan(plan);
}

export async function previewArchive(planPath: string, archivePath: string, keepRecent: number) {
  const result = await archiveCompletedTasks({ planPath, archivePath, keepRecent, preview: true });
  return archiveResponse(result);
}

export async function applyArchive(planPath: string, archivePath: string, keepRecent: number) {
  const result = await archiveCompletedTasks({ planPath, archivePath, keepRecent });
  return archiveResponse(result);
}

function serializePlan(plan: ProjectPlan): WebPlanResponse {
  return {
    projectTitle: plan.sections[0]?.title ?? "Living Project Plan",
    progressPercent: plan.progressPercent,
    progressBar: progressBar(plan.progressPercent),
    archivedCompletedTaskCount: plan.archivedCompletedTaskCount ?? 0,
    warnings: plan.warnings,
    sections: plan.sections.map(serializeSection)
  };
}

function serializeSection(section: SectionNode): WebSectionResponse {
  return {
    id: section.id,
    title: section.title,
    level: section.level,
    orderIndex: section.orderIndex,
    lineStart: section.lineStart,
    lineEnd: section.lineEnd,
    progressPercent: section.progressPercent,
    progressBar: progressBar(section.progressPercent),
    archivedCompletedTaskCount: section.archivedCompletedTaskCount ?? 0,
    sections: section.children.map(serializeSection),
    tasks: section.tasks.map(serializeTask)
  };
}

function serializeTask(task: TaskNode): WebTaskResponse {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    depth: task.depth,
    orderIndex: task.orderIndex,
    lineStart: task.lineStart,
    lineEnd: task.lineEnd,
    progressPercent: task.progressPercent,
    progressBar: progressBar(task.progressPercent),
    tasks: task.children.map(serializeTask)
  };
}

function archiveResponse(result: ArchiveResult) {
  const message = !result.changed && !result.preview
    ? "No changes required. No files changed, no backups created."
    : result.preview
      ? `${result.archivedTasks.length} task(s) would be moved.`
      : `${result.archivedTasks.length} task(s) moved to archive.`;

  return {
    preview: result.preview,
    changed: result.changed,
    movedTasks: result.archivedTasks.length,
    archivedTasks: result.archivedTasks,
    keptRecentCompletedTasks: result.keptRecentCompletedTasks,
    message,
    planBackupPath: result.planBackupPath,
    archiveBackupPath: result.archiveBackupPath,
    archivePath: result.archivePath
  };
}

function parseKeepRecent(value: unknown): number {
  if (value === undefined) {
    return 3;
  }

  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error("keepRecent must be a non-negative integer");
  }

  return value;
}

export function parseSearchRequest(body: SearchRequestBody): SearchRequest {
  if (typeof body.query !== "string" || !body.query.trim()) {
    throw new Error("query is required");
  }

  const topK = body.topK === undefined ? 5 : body.topK;
  if (typeof topK !== "number" || !Number.isInteger(topK) || topK <= 0) {
    throw new Error("topK must be a positive integer");
  }

  const minSimilarity = body.minSimilarity === undefined ? -1 : body.minSimilarity;
  if (typeof minSimilarity !== "number" || Number.isNaN(minSimilarity)) {
    throw new Error("minSimilarity must be a number");
  }

  return {
    query: body.query,
    topK,
    minSimilarity
  };
}

export function parseProposalRequest(
  body: ProposalRequestBody,
  defaults: { topK: number; minSimilarity: number } = { topK: 5, minSimilarity: 0.3 }
): ProposalRequest {
  if (typeof body.workNote !== "string" || !body.workNote.trim()) {
    throw new Error("workNote is required");
  }

  const topK = body.topK === undefined ? defaults.topK : body.topK;
  if (typeof topK !== "number" || !Number.isInteger(topK) || topK <= 0) {
    throw new Error("topK must be a positive integer");
  }

  const minSimilarity = body.minSimilarity === undefined ? defaults.minSimilarity : body.minSimilarity;
  if (typeof minSimilarity !== "number" || Number.isNaN(minSimilarity)) {
    throw new Error("minSimilarity must be a number");
  }

  return {
    workNote: body.workNote,
    topK,
    minSimilarity
  };
}

export function parseApplyProposalRequest(body: ApplyProposalRequestBody): ApplyProposalRequest {
  const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim() : "";
  if (!proposalId) {
    throw new Error("proposalId is required");
  }

  return {
    proposalId,
    selectedCompleteTaskIds: readStringArray(body.selectedCompleteTaskIds, "selectedCompleteTaskIds"),
    selectedCreateTaskIndexes: readIntegerArray(body.selectedCreateTaskIndexes, "selectedCreateTaskIndexes")
  };
}

function readStringArray(value: unknown, fieldName: string): string[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${fieldName} must be an array of strings`);
  }

  return value;
}

function readIntegerArray(value: unknown, fieldName: string): number[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value) || value.some((item) => !Number.isInteger(item))) {
    throw new Error(`${fieldName} must be an array of integers`);
  }

  return value;
}

async function readOptionalFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

function sendError(response: Response, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  response.status(400).json({ error: message });
}
