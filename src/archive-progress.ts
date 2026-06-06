import type { ProjectPlan, SectionNode, TaskNode } from "./types.js";

export interface ArchiveProgressSummary {
  archivedCompletedTaskCount: number;
}

interface ProgressStats {
  completed: number;
  total: number;
}

const headingPattern = /^##\s+(.+?)\s*$/;
const completedTaskPattern = /^\s*-\s+\[[xX]\]\s+(.+?)\s*$/;

export function applyArchivedProgress(plan: ProjectPlan, archiveMarkdown?: string): ArchiveProgressSummary {
  const archiveCounts = parseArchivedCompletedTaskCounts(archiveMarkdown);
  const matchedArchiveSections = new Set<string>();
  const projectStats = addStats(
    ...plan.sections.map((section) => calculateSectionProgressWithArchive(section, archiveCounts, matchedArchiveSections))
  );
  const unmatchedArchivedTasks = countUnmatchedArchivedTasks(archiveCounts, matchedArchiveSections);
  const totalStats = {
    completed: projectStats.completed + unmatchedArchivedTasks,
    total: projectStats.total + unmatchedArchivedTasks
  };

  plan.archivedCompletedTaskCount = sumMapValues(archiveCounts);
  plan.progressPercent = percentage(totalStats);

  return {
    archivedCompletedTaskCount: plan.archivedCompletedTaskCount
  };
}

export function parseArchivedCompletedTaskCounts(archiveMarkdown?: string): Map<string, number> {
  const counts = new Map<string, number>();

  if (!archiveMarkdown) {
    return counts;
  }

  let currentSection = "";

  for (const line of archiveMarkdown.split(/\r?\n/)) {
    const headingMatch = line.match(headingPattern);
    if (headingMatch) {
      currentSection = headingMatch[1]?.trim() ?? "";
      continue;
    }

    if (currentSection && completedTaskPattern.test(line)) {
      counts.set(currentSection, (counts.get(currentSection) ?? 0) + 1);
    }
  }

  return counts;
}

function calculateSectionProgressWithArchive(
  section: SectionNode,
  archiveCounts: Map<string, number>,
  matchedArchiveSections: Set<string>
): ProgressStats {
  const ownTaskStats = addStats(...section.tasks.map(countTaskLeaves));
  const childStats = addStats(
    ...section.children.map((child) => calculateSectionProgressWithArchive(child, archiveCounts, matchedArchiveSections))
  );
  const archivedCompleted = archiveCounts.get(section.title) ?? 0;

  if (archivedCompleted > 0) {
    matchedArchiveSections.add(section.title);
  }

  const stats = {
    completed: ownTaskStats.completed + childStats.completed + archivedCompleted,
    total: ownTaskStats.total + childStats.total + archivedCompleted
  };

  section.archivedCompletedTaskCount = archivedCompleted;
  section.progressPercent = percentage(stats);

  return stats;
}

function countTaskLeaves(task: TaskNode): ProgressStats {
  if (task.children.length === 0) {
    return {
      completed: task.status === "completed" ? 1 : 0,
      total: 1
    };
  }

  return addStats(...task.children.map(countTaskLeaves));
}

function addStats(...stats: ProgressStats[]): ProgressStats {
  return stats.reduce(
    (total, current) => ({
      completed: total.completed + current.completed,
      total: total.total + current.total
    }),
    { completed: 0, total: 0 }
  );
}

function percentage(stats: ProgressStats): number {
  if (stats.total === 0) {
    return 0;
  }

  return Math.round((stats.completed / stats.total) * 100);
}

function countUnmatchedArchivedTasks(archiveCounts: Map<string, number>, matchedArchiveSections: Set<string>): number {
  let count = 0;

  for (const [sectionTitle, sectionCount] of archiveCounts) {
    if (!matchedArchiveSections.has(sectionTitle)) {
      count += sectionCount;
    }
  }

  return count;
}

function sumMapValues(map: Map<string, number>): number {
  let total = 0;

  for (const value of map.values()) {
    total += value;
  }

  return total;
}

