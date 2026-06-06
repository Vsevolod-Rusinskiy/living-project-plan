import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { applyArchivedProgress } from "./archive-progress.js";
import { parseProjectPlanFile } from "./parser.js";
import { formatProjectPlan } from "./format.js";

const planPath = process.argv[2] ?? "data/workspace/PROJECT_PLAN.md";

try {
  const plan = await parseProjectPlanFile(planPath);
  const archiveMarkdown = await readOptionalFile(join(dirname(planPath), "PROJECT_ARCHIVE.md"));
  applyArchivedProgress(plan, archiveMarkdown);
  console.log(formatProjectPlan(plan));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to analyze project plan: ${message}`);
  process.exitCode = 1;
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
