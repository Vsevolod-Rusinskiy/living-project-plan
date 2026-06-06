import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import express, { type Request, type Response } from "express";
import { archiveCompletedTasks, type ArchiveResult } from "../archive.js";
import { applyArchivedProgress } from "../archive-progress.js";
import { progressBar } from "../progress.js";
import { parseProjectPlanFile } from "../parser.js";
import type { ProjectPlan, SectionNode, TaskNode } from "../types.js";

export interface WebAppOptions {
  workspaceRoot?: string;
  planPath?: string;
  archivePath?: string;
  staticRoot?: string;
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

export function createWebApp(options: WebAppOptions = {}): express.Express {
  const workspaceRoot = resolve(options.workspaceRoot ?? "data/workspace");
  const planPath = resolve(options.planPath ?? join(workspaceRoot, "PROJECT_PLAN.md"));
  const archivePath = resolve(options.archivePath ?? join(dirname(planPath), "PROJECT_ARCHIVE.md"));
  const staticRoot = resolve(options.staticRoot ?? "public");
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

  return app;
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
