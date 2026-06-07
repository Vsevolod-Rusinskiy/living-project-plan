import { createHash } from "node:crypto";
import type { SectionNode, TaskNode } from "../types.js";
import type { TaskChunkInput } from "./types.js";

export interface TaskChunkSource {
  sourceFile: string;
  sectionTitle: string;
  taskText: string;
  taskPath: string;
  lineStart: number;
  completed: boolean;
  textForEmbedding: string;
  contentHash: string;
}

export function extractTaskChunkSources(sections: SectionNode[], sourceFile: string): TaskChunkSource[] {
  return sections.flatMap((section) => extractSectionTaskChunks(section, sourceFile, []));
}

export function withEmbedding(
  source: TaskChunkSource,
  embedding: number[],
  embeddingConfig: { provider: string; model: string; dimensions: number }
): TaskChunkInput {
  return {
    sourceFile: source.sourceFile,
    sectionTitle: source.sectionTitle,
    taskText: source.taskText,
    taskPath: source.taskPath,
    lineStart: source.lineStart,
    completed: source.completed,
    contentHash: source.contentHash,
    embedding,
    embeddingProvider: embeddingConfig.provider,
    embeddingModel: embeddingConfig.model,
    embeddingDimensions: embeddingConfig.dimensions
  };
}

function extractSectionTaskChunks(section: SectionNode, sourceFile: string, parentSections: string[]): TaskChunkSource[] {
  const sectionPath = [...parentSections, section.title];
  const taskChunks = section.tasks.flatMap((task) => extractTaskChunks(task, sourceFile, section.title, sectionPath, []));
  const childChunks = section.children.flatMap((child) => extractSectionTaskChunks(child, sourceFile, sectionPath));

  return [...taskChunks, ...childChunks];
}

function extractTaskChunks(
  task: TaskNode,
  sourceFile: string,
  sectionTitle: string,
  sectionPath: string[],
  parentTasks: string[]
): TaskChunkSource[] {
  const taskPath = [...sectionPath, ...parentTasks, task.title].join(" > ");
  const textForEmbedding = [
    `Section: ${sectionTitle}`,
    `Task path: ${taskPath}`,
    `Task: ${task.title}`,
    `Status: ${task.status}`
  ].join("\n");
  const current: TaskChunkSource = {
    sourceFile,
    sectionTitle,
    taskText: task.title,
    taskPath,
    lineStart: task.lineStart,
    completed: task.status === "completed",
    textForEmbedding,
    contentHash: hashContent(textForEmbedding)
  };

  return [
    current,
    ...task.children.flatMap((child) => extractTaskChunks(child, sourceFile, sectionTitle, sectionPath, [...parentTasks, task.title]))
  ];
}

function hashContent(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
