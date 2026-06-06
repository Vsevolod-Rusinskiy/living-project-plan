import { parseProjectPlanFile } from "./parser.js";
import { formatProjectPlan } from "./format.js";

const planPath = process.argv[2] ?? "data/workspace/PROJECT_PLAN.md";

try {
  const plan = await parseProjectPlanFile(planPath);
  console.log(formatProjectPlan(plan));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to analyze project plan: ${message}`);
  process.exitCode = 1;
}

