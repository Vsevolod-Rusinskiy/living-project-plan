import type { ProjectPlan, SectionNode, TaskNode } from "./types.js";

export function calculateTaskProgress(task: TaskNode): number {
  if (task.children.length === 0) {
    task.progressPercent = task.status === "completed" ? 100 : 0;
    return task.progressPercent;
  }

  task.progressPercent = average(task.children.map(calculateTaskProgress));
  return task.progressPercent;
}

export function calculateSectionProgress(section: SectionNode): number {
  const taskProgress = section.tasks.map(calculateTaskProgress);
  const childSectionProgress = section.children
    .map((child) => ({
      progress: calculateSectionProgress(child),
      contributes: sectionContributesToProgress(child)
    }))
    .filter((child) => child.contributes)
    .map((child) => child.progress);

  section.progressPercent = average([...taskProgress, ...childSectionProgress]);
  return section.progressPercent;
}

export function calculateProjectProgress(plan: ProjectPlan): number {
  const sectionProgress = plan.sections
    .map((section) => ({
      progress: calculateSectionProgress(section),
      contributes: sectionContributesToProgress(section)
    }))
    .filter((section) => section.contributes)
    .map((section) => section.progress);

  plan.progressPercent = average(sectionProgress);
  return plan.progressPercent;
}

export function progressBar(percent: number): string {
  const normalized = Math.max(0, Math.min(100, Math.round(percent)));
  const filled = Math.round(normalized / 10);
  return `${"🟩".repeat(filled)}${"⬜".repeat(10 - filled)}`;
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round(total / values.length);
}

function sectionContributesToProgress(section: SectionNode): boolean {
  return section.tasks.length > 0 || section.children.some(sectionContributesToProgress);
}
