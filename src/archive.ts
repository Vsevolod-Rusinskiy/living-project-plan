import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseProjectPlan } from "./parser.js";
import type { ProjectPlan, SectionNode, TaskNode } from "./types.js";

export interface ArchiveOptions {
  planPath: string;
  archivePath?: string;
  keepRecent?: number;
  preview?: boolean;
  date?: string;
}

export interface ArchivedTask {
  title: string;
  sectionTitle: string;
  lineStart: number;
}

export interface ArchiveResult {
  preview: boolean;
  changed: boolean;
  planPath: string;
  archivePath: string;
  planBackupPath?: string;
  archiveBackupPath?: string;
  archivedTasks: ArchivedTask[];
  keptRecentCompletedTasks: ArchivedTask[];
  updatedPlanMarkdown: string;
  updatedArchiveMarkdown: string;
}

interface ArchiveCandidate extends ArchivedTask {
  task: TaskNode;
  section: SectionNode;
}

const checkboxPattern = /^(\s*)-\s+\[([ xX])\]\s+(.+?)\s*$/;

export async function archiveCompletedTasks(options: ArchiveOptions): Promise<ArchiveResult> {
  const keepRecent = normalizeKeepRecent(options.keepRecent);
  const archivePath = options.archivePath ?? join(dirname(options.planPath), "PROJECT_ARCHIVE.md");
  const date = options.date ?? today();
  const planMarkdown = await readFile(options.planPath, "utf8");
  const archiveMarkdown = await readOptionalFile(archivePath);
  const plan = parseProjectPlan(planMarkdown, options.planPath);
  const { archivedTasks, keptRecentCompletedTasks } = selectArchiveTasks(plan, keepRecent);
  const archivedLineNumbers = new Set(archivedTasks.map((candidate) => candidate.lineStart));
  const hasChanges = archivedTasks.length > 0;
  const updatedPlanMarkdown = hasChanges ? removeArchivedTasks(planMarkdown, plan, archivedLineNumbers) : planMarkdown;
  const updatedArchiveMarkdown = hasChanges ? buildArchiveMarkdown(archiveMarkdown, archivedTasks, date) : archiveMarkdown ?? "";

  const result: ArchiveResult = {
    preview: options.preview ?? false,
    changed: hasChanges,
    planPath: options.planPath,
    archivePath,
    archivedTasks: archivedTasks.map(toArchivedTask),
    keptRecentCompletedTasks: keptRecentCompletedTasks.map(toArchivedTask),
    updatedPlanMarkdown,
    updatedArchiveMarkdown
  };

  if (options.preview) {
    return result;
  }

  if (!hasChanges) {
    return result;
  }

  await mkdir(dirname(options.planPath), { recursive: true });
  await mkdir(dirname(archivePath), { recursive: true });

  const planBackupPath = `${options.planPath}.bak`;
  await copyFile(options.planPath, planBackupPath);
  result.planBackupPath = planBackupPath;

  if (await fileExists(archivePath)) {
    const archiveBackupPath = `${archivePath}.bak`;
    await copyFile(archivePath, archiveBackupPath);
    result.archiveBackupPath = archiveBackupPath;
  }

  await writeFile(options.planPath, updatedPlanMarkdown, "utf8");
  await writeFile(archivePath, updatedArchiveMarkdown, "utf8");

  return result;
}

function selectArchiveTasks(plan: ProjectPlan, keepRecent: number): {
  archivedTasks: ArchiveCandidate[];
  keptRecentCompletedTasks: ArchiveCandidate[];
} {
  const archivedTasks: ArchiveCandidate[] = [];
  const keptRecentCompletedTasks: ArchiveCandidate[] = [];

  for (const section of flattenSections(plan.sections)) {
    const completedLeaves = flattenTasks(section.tasks)
      .filter((task) => task.status === "completed" && task.children.length === 0)
      .map((task) => ({
        task,
        section,
        title: task.title,
        sectionTitle: section.title,
        lineStart: task.lineStart
      }));

    const splitIndex = Math.max(0, completedLeaves.length - keepRecent);
    archivedTasks.push(...completedLeaves.slice(0, splitIndex));
    keptRecentCompletedTasks.push(...completedLeaves.slice(splitIndex));
  }

  return { archivedTasks, keptRecentCompletedTasks };
}

function removeArchivedTasks(markdown: string, plan: ProjectPlan, archivedLineNumbers: Set<number>): string {
  if (archivedLineNumbers.size === 0) {
    return markdown;
  }

  const removableParentLineNumbers = findRemovableParentLineNumbers(plan, archivedLineNumbers);
  const linesToRemove = new Set([...archivedLineNumbers, ...removableParentLineNumbers]);
  const lines = markdown.split(/\r?\n/);
  return lines.filter((_, index) => !linesToRemove.has(index + 1)).join("\n");
}

function findRemovableParentLineNumbers(plan: ProjectPlan, archivedLineNumbers: Set<number>): Set<number> {
  const removable = new Set<number>();

  for (const section of flattenSections(plan.sections)) {
    for (const task of section.tasks) {
      markRemovableParents(task, archivedLineNumbers, removable);
    }
  }

  return removable;
}

function markRemovableParents(task: TaskNode, archivedLineNumbers: Set<number>, removable: Set<number>): boolean {
  if (task.children.length === 0) {
    return archivedLineNumbers.has(task.lineStart);
  }

  const allChildrenRemoved = task.children.every((child) => markRemovableParents(child, archivedLineNumbers, removable));

  if (allChildrenRemoved && task.status === "completed") {
    removable.add(task.lineStart);
    return true;
  }

  return false;
}

function buildArchiveMarkdown(existingMarkdown: string | undefined, tasks: ArchiveCandidate[], date: string): string {
  const lines = normalizeArchiveLines(existingMarkdown);
  const existingKeys = collectArchiveKeys(lines);
  const sections = new Map<string, ArchiveCandidate[]>();

  for (const task of tasks) {
    const key = archiveKey(task.sectionTitle, task.title);
    if (existingKeys.has(key)) {
      continue;
    }

    const sectionTasks = sections.get(task.sectionTitle) ?? [];
    sectionTasks.push(task);
    sections.set(task.sectionTitle, sectionTasks);
    existingKeys.add(key);
  }

  for (const [sectionTitle, sectionTasks] of sections) {
    ensureSection(lines, sectionTitle);

    for (const task of sectionTasks) {
      lines.push(`- [x] ${task.title} (archived ${date})`);
    }

    lines.push("");
  }

  return `${trimTrailingBlankLines(lines).join("\n")}\n`;
}

function normalizeArchiveLines(existingMarkdown: string | undefined): string[] {
  if (!existingMarkdown || existingMarkdown.trim().length === 0) {
    return ["# Project Archive", ""];
  }

  const lines = existingMarkdown.split(/\r?\n/);
  if (lines[0]?.trim() !== "# Project Archive") {
    return ["# Project Archive", "", ...lines];
  }

  return lines;
}

function collectArchiveKeys(lines: string[]): Set<string> {
  const keys = new Set<string>();
  let currentSection = "";

  for (const line of lines) {
    if (line.startsWith("## ")) {
      currentSection = line.slice(3).trim();
      continue;
    }

    const match = line.match(checkboxPattern);
    if (match) {
      keys.add(archiveKey(currentSection, stripArchivedDate(match[3]?.trim() ?? "")));
    }
  }

  return keys;
}

function ensureSection(lines: string[], sectionTitle: string): void {
  if (lines.some((line) => line.trim() === `## ${sectionTitle}`)) {
    return;
  }

  if (lines.length > 0 && lines[lines.length - 1] !== "") {
    lines.push("");
  }

  lines.push(`## ${sectionTitle}`);
  lines.push("");
}

function stripArchivedDate(title: string): string {
  return title.replace(/\s+\(archived \d{4}-\d{2}-\d{2}\)\s*$/, "");
}

function archiveKey(sectionTitle: string, taskTitle: string): string {
  return `${sectionTitle.trim()}\0${taskTitle.trim()}`;
}

function flattenSections(sections: SectionNode[]): SectionNode[] {
  return sections.flatMap((section) => [section, ...flattenSections(section.children)]);
}

function flattenTasks(tasks: TaskNode[]): TaskNode[] {
  return tasks.flatMap((task) => [task, ...flattenTasks(task.children)]);
}

function toArchivedTask(candidate: ArchiveCandidate): ArchivedTask {
  return {
    title: candidate.title,
    sectionTitle: candidate.sectionTitle,
    lineStart: candidate.lineStart
  };
}

function normalizeKeepRecent(value: number | undefined): number {
  if (value === undefined) {
    return 3;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw new Error("--keep-recent must be a non-negative integer");
  }

  return value;
}

function trimTrailingBlankLines(lines: string[]): string[] {
  const trimmed = [...lines];
  while (trimmed.length > 1 && trimmed[trimmed.length - 1] === "") {
    trimmed.pop();
  }

  return trimmed;
}

async function readOptionalFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return false;
    }

    throw error;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
