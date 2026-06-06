import { archiveCompletedTasks } from "./archive.js";

const args = process.argv.slice(2);

try {
  const options = parseArgs(args);
  const result = await archiveCompletedTasks(options);

  if (!result.preview && !result.changed) {
    console.log("No changes required. No files changed, no backups created.");
    console.log(`Moved tasks: ${result.archivedTasks.length}`);
    console.log(`Archive path: ${result.archivePath}`);
    process.exit(0);
  }

  console.log(result.preview ? "Archive preview" : "Archive complete");
  console.log(`Moved tasks: ${result.archivedTasks.length}`);

  if (result.archivedTasks.length > 0) {
    console.log("Tasks:");
    for (const task of result.archivedTasks) {
      console.log(`- ${task.sectionTitle}: ${task.title}`);
    }
  }

  console.log(`Recently completed tasks kept in plan: ${result.keptRecentCompletedTasks.length}`);
  console.log(`Archive path: ${result.archivePath}`);

  if (result.preview) {
    console.log("Preview mode: no files changed, no backups created.");
  } else {
    console.log(`Plan backup: ${result.planBackupPath ?? "not created"}`);
    console.log(`Archive backup: ${result.archiveBackupPath ?? "not created"}`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to archive tasks: ${message}`);
  process.exitCode = 1;
}

function parseArgs(args: string[]): {
  planPath: string;
  archivePath?: string;
  keepRecent?: number;
  preview: boolean;
} {
  let planPath = "data/workspace/PROJECT_PLAN.md";
  let archivePath: string | undefined;
  let keepRecent: number | undefined;
  let preview = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--preview") {
      preview = true;
      continue;
    }

    if (arg === "--keep-recent") {
      const rawValue = args[index + 1];
      if (rawValue === undefined) {
        throw new Error("--keep-recent requires a value");
      }

      keepRecent = Number(rawValue);
      index += 1;
      continue;
    }

    if (arg === "--plan") {
      const rawValue = args[index + 1];
      if (rawValue === undefined) {
        throw new Error("--plan requires a path");
      }

      planPath = rawValue;
      index += 1;
      continue;
    }

    if (arg === "--archive") {
      const rawValue = args[index + 1];
      if (rawValue === undefined) {
        throw new Error("--archive requires a path");
      }

      archivePath = rawValue;
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg ?? ""}`);
  }

  return { planPath, archivePath, keepRecent, preview };
}
