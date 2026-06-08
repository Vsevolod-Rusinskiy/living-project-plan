import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { IndexSummary } from "../indexing/types.js";
import { parseProjectPlan } from "../parser.js";
import type { SectionNode, TaskNode } from "../types.js";
import type { AiCreateTaskProposal } from "./types.js";
import type { ProposalStore, StoredProposal } from "./proposal-store.js";

export interface ApplyProposalInput {
  proposalId: string;
  selectedCompleteTaskIds: string[];
  selectedCreateTaskIndexes: number[];
  planPath: string;
  store: ProposalStore;
  reindex: () => Promise<IndexSummary>;
}

export interface AppliedCompleteTask {
  id: string;
  taskText: string;
  lineStart: number;
}

export interface AppliedCreateTask {
  index: number;
  text: string;
  sectionTitle: string;
}

export interface ApplyProposalResult {
  changed: boolean;
  message: string;
  proposalId: string;
  planPath: string;
  planBackupPath?: string;
  appliedCompleteTasks: AppliedCompleteTask[];
  appliedCreateTasks: AppliedCreateTask[];
  indexingSummary?: IndexSummary;
  indexingWarning?: string;
}

const openCheckboxPattern = /^(\s*-\s+)\[ \](\s+.+?)\s*$/;

export async function applyStoredProposal(input: ApplyProposalInput): Promise<ApplyProposalResult> {
  const proposalId = input.proposalId.trim();
  if (!proposalId) {
    throw new Error("proposalId is required");
  }

  const stored = input.store.get(proposalId);
  validateSelections(stored, input.selectedCompleteTaskIds, input.selectedCreateTaskIndexes);

  if (input.selectedCompleteTaskIds.length === 0 && input.selectedCreateTaskIndexes.length === 0) {
    return {
      changed: false,
      message: "No changes selected. No files changed, no backups created.",
      proposalId,
      planPath: input.planPath,
      appliedCompleteTasks: [],
      appliedCreateTasks: []
    };
  }

  const originalMarkdown = await readFile(input.planPath, "utf8");
  const currentHash = hashMarkdown(originalMarkdown);
  if (currentHash !== stored.planHash) {
    throw new Error("PROJECT_PLAN.md changed after preview. Generate a new proposal.");
  }

  const update = buildUpdatedMarkdown(originalMarkdown, stored, input.selectedCompleteTaskIds, input.selectedCreateTaskIndexes);
  if (!update.changed) {
    return {
      changed: false,
      message: "No changes required. No files changed, no backups created.",
      proposalId,
      planPath: input.planPath,
      appliedCompleteTasks: [],
      appliedCreateTasks: []
    };
  }

  await mkdir(dirname(input.planPath), { recursive: true });
  const planBackupPath = `${input.planPath}.bak`;
  await copyFile(input.planPath, planBackupPath);
  await atomicWriteFile(input.planPath, update.markdown);
  input.store.markApplied(proposalId);

  const result: ApplyProposalResult = {
    changed: true,
    message: "Changes applied after explicit confirmation.",
    proposalId,
    planPath: input.planPath,
    planBackupPath,
    appliedCompleteTasks: update.appliedCompleteTasks,
    appliedCreateTasks: update.appliedCreateTasks
  };

  try {
    result.indexingSummary = await input.reindex();
  } catch (error) {
    result.indexingWarning = `Reindex failed after Markdown update. Run npm run index:reset. ${formatError(error)}`;
  }

  return result;
}

export function hashMarkdown(markdown: string): string {
  return createHash("sha256").update(markdown).digest("hex");
}

function validateSelections(
  stored: StoredProposal,
  selectedCompleteTaskIds: string[],
  selectedCreateTaskIndexes: number[]
): void {
  const allowedCompleteIds = new Set(stored.proposal.completeTaskIds);

  for (const id of selectedCompleteTaskIds) {
    if (!allowedCompleteIds.has(id)) {
      throw new Error(`selectedCompleteTaskIds contains unknown or unapproved task id: ${id}`);
    }
  }

  for (const index of selectedCreateTaskIndexes) {
    if (!Number.isInteger(index) || index < 0 || index >= stored.proposal.createTasks.length) {
      throw new Error(`selectedCreateTaskIndexes contains unknown create task index: ${index}`);
    }
  }
}

function buildUpdatedMarkdown(
  originalMarkdown: string,
  stored: StoredProposal,
  selectedCompleteTaskIds: string[],
  selectedCreateTaskIndexes: number[]
): {
  changed: boolean;
  markdown: string;
  appliedCompleteTasks: AppliedCompleteTask[];
  appliedCreateTasks: AppliedCreateTask[];
} {
  const plan = parseProjectPlan(originalMarkdown);
  const lines = originalMarkdown.split(/\r?\n/);
  const taskById = new Map(stored.retrievedTasks.map((task) => [task.id, task]));
  const appliedCompleteTasks: AppliedCompleteTask[] = [];
  const appliedCreateTasks: AppliedCreateTask[] = [];
  const sectionInsertOffsets = new Map<string, number>();

  for (const id of selectedCompleteTaskIds) {
    const retrievedTask = taskById.get(id);
    if (!retrievedTask) {
      throw new Error(`Retrieved task not found for selected id: ${id}`);
    }

    const parsedTask = findTaskByLine(plan.sections, retrievedTask.lineStart);
    if (!parsedTask) {
      throw new Error(`Task no longer exists at PROJECT_PLAN.md:${retrievedTask.lineStart}`);
    }

    if (parsedTask.status !== "open") {
      throw new Error(`Task is not open at PROJECT_PLAN.md:${retrievedTask.lineStart}`);
    }

    if (parsedTask.title !== retrievedTask.taskText) {
      throw new Error(`Task text changed at PROJECT_PLAN.md:${retrievedTask.lineStart}. Generate a new proposal.`);
    }

    const lineIndex = retrievedTask.lineStart - 1;
    const line = lines[lineIndex];
    const match = line?.match(openCheckboxPattern);
    if (!match) {
      throw new Error(`Task line is not an open checkbox at PROJECT_PLAN.md:${retrievedTask.lineStart}`);
    }

    lines[lineIndex] = `${match[1]}[x]${match[2]}`;
    appliedCompleteTasks.push({
      id,
      taskText: retrievedTask.taskText,
      lineStart: retrievedTask.lineStart
    });
  }

  const createTasks = inputCreateTasks(stored, selectedCreateTaskIndexes);
  for (const createTask of createTasks) {
    if (createTask.task.parentTaskId !== null) {
      throw new Error("Creating nested tasks from proposals is not supported in Phase 6B. Create tasks can only be added at section level.");
    }

    const section = findUniqueSectionByTitle(plan.sections, createTask.task.sectionTitle);
    if (!section) {
      throw new Error(`Section not found for create task: ${createTask.task.sectionTitle}`);
    }

    const offset = sectionInsertOffsets.get(section.id) ?? 0;
    const insertIndex = findSectionLevelInsertIndex(section, lines) + offset;
    lines.splice(insertIndex, 0, `- [ ] ${createTask.task.text}`);
    sectionInsertOffsets.set(section.id, offset + 1);
    appliedCreateTasks.push({
      index: createTask.index,
      text: createTask.task.text,
      sectionTitle: createTask.task.sectionTitle
    });
  }

  return {
    changed: appliedCompleteTasks.length > 0 || appliedCreateTasks.length > 0,
    markdown: lines.join("\n"),
    appliedCompleteTasks,
    appliedCreateTasks
  };
}

function inputCreateTasks(stored: StoredProposal, indexes: number[]): Array<{ index: number; task: AiCreateTaskProposal }> {
  return indexes.map((index) => ({
    index,
    task: stored.proposal.createTasks[index]!
  }));
}

function findTaskByLine(sections: SectionNode[], lineStart: number): TaskNode | undefined {
  for (const section of sections) {
    for (const task of flattenTasks(section.tasks)) {
      if (task.lineStart === lineStart) {
        return task;
      }
    }

    const childTask = findTaskByLine(section.children, lineStart);
    if (childTask) {
      return childTask;
    }
  }

  return undefined;
}

function flattenTasks(tasks: TaskNode[]): TaskNode[] {
  return tasks.flatMap((task) => [task, ...flattenTasks(task.children)]);
}

function findUniqueSectionByTitle(sections: SectionNode[], title: string): SectionNode | undefined {
  const matches = flattenSections(sections).filter((section) => section.title === title);
  if (matches.length > 1) {
    throw new Error(`Section title is ambiguous for create task: ${title}`);
  }

  return matches[0];
}

function flattenSections(sections: SectionNode[]): SectionNode[] {
  return sections.flatMap((section) => [section, ...flattenSections(section.children)]);
}

function findSectionLevelInsertIndex(section: SectionNode, lines: string[]): number {
  const firstChildSection = section.children[0];
  if (firstChildSection) {
    return firstChildSection.lineStart - 1;
  }

  let insertIndex = section.lineEnd;
  while (insertIndex > section.lineStart && lines[insertIndex - 1]?.trim() === "") {
    insertIndex -= 1;
  }

  return insertIndex;
}

async function atomicWriteFile(path: string, content: string): Promise<void> {
  const tempPath = `${path}.tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await writeFile(tempPath, content, "utf8");
  await rename(tempPath, path);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
