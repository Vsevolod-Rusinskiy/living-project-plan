export type TaskStatus = "open" | "completed";

export interface TaskNode {
  id: string;
  title: string;
  status: TaskStatus;
  depth: number;
  indent: number;
  orderIndex: number;
  lineStart: number;
  lineEnd: number;
  rawMarkdown: string;
  children: TaskNode[];
  progressPercent: number;
}

export interface SectionNode {
  id: string;
  title: string;
  level: number;
  orderIndex: number;
  lineStart: number;
  lineEnd: number;
  children: SectionNode[];
  tasks: TaskNode[];
  progressPercent: number;
  archivedCompletedTaskCount?: number;
}

export interface ParserWarning {
  line: number;
  message: string;
}

export interface ProjectPlan {
  path?: string;
  sections: SectionNode[];
  warnings: ParserWarning[];
  progressPercent: number;
  archivedCompletedTaskCount?: number;
}
