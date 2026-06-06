import { readFile } from "node:fs/promises";
import type { ProjectPlan, SectionNode, TaskNode } from "./types.js";
import { calculateProjectProgress } from "./progress.js";

const headingPattern = /^(#{1,6})\s+(.+?)\s*$/;
const checkboxPattern = /^(\s*)-\s+\[([ xX])\]\s+(.+?)\s*$/;

export async function parseProjectPlanFile(path: string): Promise<ProjectPlan> {
  const markdown = await readFile(path, "utf8");
  return parseProjectPlan(markdown, path);
}

export function parseProjectPlan(markdown: string, path?: string): ProjectPlan {
  const plan: ProjectPlan = {
    path,
    sections: [],
    warnings: [],
    progressPercent: 0
  };

  const root: SectionNode = createSection("root", "Root", 0, 0, 0);
  const sectionStack: SectionNode[] = [root];
  let currentSection = root;
  let taskStack: TaskNode[] = [];

  const lines = markdown.split(/\r?\n/);

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    const headingMatch = line.match(headingPattern);

    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const title = headingMatch[2]?.trim() ?? "";
      const section = createSection(`section-${lineNumber}`, title, level, lineNumber, currentSection.children.length);

      while (sectionStack.length > 1 && sectionStack[sectionStack.length - 1]!.level >= level) {
        sectionStack.pop();
      }

      const parent = sectionStack[sectionStack.length - 1]!;
      section.orderIndex = parent.children.length;
      parent.children.push(section);
      sectionStack.push(section);
      currentSection = section;
      taskStack = [];
      return;
    }

    const checkboxMatch = line.match(checkboxPattern);

    if (!checkboxMatch) {
      return;
    }

    const indent = checkboxMatch[1]?.length ?? 0;
    const mark = checkboxMatch[2] ?? " ";
    const title = checkboxMatch[3]?.trim() ?? "";
    const parent = findTaskParent(taskStack, indent);
    const siblings = parent ? parent.children : currentSection.tasks;

    if (parent && indent <= parent.indent) {
      plan.warnings.push({
        line: lineNumber,
        message: "Task indentation is ambiguous; attached task to the nearest valid parent."
      });
    }

    const task: TaskNode = {
      id: `task-${lineNumber}`,
      title,
      status: mark.toLowerCase() === "x" ? "completed" : "open",
      depth: parent ? parent.depth + 1 : 0,
      indent,
      orderIndex: siblings.length,
      lineStart: lineNumber,
      lineEnd: lineNumber,
      rawMarkdown: line,
      children: [],
      progressPercent: 0
    };

    siblings.push(task);
    taskStack = [...taskStack.filter((item) => item.indent < indent), task];
  });

  updateSectionLineEnds(root, lines.length);
  plan.sections = root.children;
  calculateProjectProgress(plan);

  return plan;
}

function findTaskParent(taskStack: TaskNode[], indent: number): TaskNode | undefined {
  for (let index = taskStack.length - 1; index >= 0; index -= 1) {
    const candidate = taskStack[index];
    if (candidate && candidate.indent < indent) {
      return candidate;
    }
  }

  return undefined;
}

function createSection(
  id: string,
  title: string,
  level: number,
  lineStart: number,
  orderIndex: number
): SectionNode {
  return {
    id,
    title,
    level,
    orderIndex,
    lineStart,
    lineEnd: lineStart,
    children: [],
    tasks: [],
    progressPercent: 0
  };
}

function updateSectionLineEnds(section: SectionNode, fallbackLineEnd: number): void {
  section.lineEnd = fallbackLineEnd;

  section.children.forEach((child, index) => {
    const nextSibling = section.children[index + 1];
    child.lineEnd = nextSibling ? nextSibling.lineStart - 1 : section.lineEnd;
    updateSectionLineEnds(child, child.lineEnd);
  });
}

