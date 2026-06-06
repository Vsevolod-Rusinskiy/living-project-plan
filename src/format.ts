import type { ProjectPlan, SectionNode, TaskNode } from "./types.js";
import { progressBar } from "./progress.js";

export function formatProjectPlan(plan: ProjectPlan): string {
  const lines: string[] = [];

  lines.push(`Project progress: ${plan.progressPercent}% ${progressBar(plan.progressPercent)}`);
  lines.push(`Archived completed tasks: ${plan.archivedCompletedTaskCount ?? 0}`);
  lines.push("");
  lines.push("Sections:");

  for (const section of plan.sections) {
    appendSection(lines, section, 0);
  }

  if (plan.warnings.length > 0) {
    lines.push("");
    lines.push("Warnings:");
    for (const warning of plan.warnings) {
      lines.push(`- line ${warning.line}: ${warning.message}`);
    }
  }

  return lines.join("\n");
}

function appendSection(lines: string[], section: SectionNode, depth: number): void {
  const indent = "  ".repeat(depth);
  lines.push(`${indent}${"#".repeat(section.level)} ${section.title} - ${section.progressPercent}% ${progressBar(section.progressPercent)}`);

  for (const task of section.tasks) {
    appendTask(lines, task, depth + 1);
  }

  for (const child of section.children) {
    appendSection(lines, child, depth + 1);
  }
}

function appendTask(lines: string[], task: TaskNode, depth: number): void {
  const indent = "  ".repeat(depth);
  const checkbox = task.status === "completed" ? "[x]" : "[ ]";
  lines.push(`${indent}- ${checkbox} ${task.title} - ${task.progressPercent}% ${progressBar(task.progressPercent)}`);

  for (const child of task.children) {
    appendTask(lines, child, depth + 1);
  }
}
