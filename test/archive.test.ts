import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveCompletedTasks } from "../src/archive.js";
import { parseProjectPlanFile } from "../src/parser.js";

const date = "2026-06-06";

test("archives old completed leaf tasks", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Old done
- [x] Recent done
`);

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 1, date });
  const plan = await readFile(workspace.planPath, "utf8");
  const archive = await readFile(workspace.archivePath, "utf8");

  assert.equal(result.archivedTasks.length, 1);
  assert.match(plan, /Recent done/);
  assert.doesNotMatch(plan, /Old done/);
  assert.match(archive, /# Project Archive/);
  assert.match(archive, /## Section/);
  assert.match(archive, /- \[x\] Old done \(archived 2026-06-06\)/);
});

test("never archives open tasks", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
- [ ] Open
`);

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const plan = await readFile(workspace.planPath, "utf8");

  assert.doesNotMatch(plan, /Done/);
  assert.match(plan, /Open/);
});

test("keeps the last N completed leaf tasks in the plan", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done one
- [x] Done two
- [x] Done three
`);

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 2, date });
  const plan = await readFile(workspace.planPath, "utf8");

  assert.deepEqual(result.archivedTasks.map((task) => task.title), ["Done one"]);
  assert.deepEqual(result.keptRecentCompletedTasks.map((task) => task.title), ["Done two", "Done three"]);
  assert.doesNotMatch(plan, /Done one/);
  assert.match(plan, /Done two/);
  assert.match(plan, /Done three/);
});

test("archives all completed leaf tasks when N is zero", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done one
- [x] Done two
`);

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const plan = await readFile(workspace.planPath, "utf8");

  assert.equal(result.archivedTasks.length, 2);
  assert.doesNotMatch(plan, /Done one/);
  assert.doesNotMatch(plan, /Done two/);
});

test("does not archive completed tasks when there are fewer than N", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done one
- [x] Done two
`);

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 3, date });
  const plan = await readFile(workspace.planPath, "utf8");

  assert.equal(result.archivedTasks.length, 0);
  assert.match(plan, /Done one/);
  assert.match(plan, /Done two/);
});

test("archives nested completed leaf tasks without archiving open parents", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [ ] Parent
  - [x] Old child
  - [x] Recent child
  - [ ] Open child
`);

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 1, date });
  const plan = await readFile(workspace.planPath, "utf8");
  const archive = await readFile(workspace.archivePath, "utf8");

  assert.match(plan, /Parent/);
  assert.doesNotMatch(plan, /Old child/);
  assert.match(plan, /Recent child/);
  assert.match(plan, /Open child/);
  assert.match(archive, /Old child/);
});

test("handles empty sections", async () => {
  const workspace = await createWorkspace(`# Project

## Empty

## Section

- [x] Done
`);

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const plan = await readFile(workspace.planPath, "utf8");

  assert.equal(result.archivedTasks.length, 1);
  assert.match(plan, /## Empty/);
});

test("creates PROJECT_ARCHIVE.md when it is missing", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });

  assert.equal(await fileExists(workspace.archivePath), true);
});

test("appends to an existing archive", async () => {
  const workspace = await createWorkspace(
    `# Project

## New Section

- [x] New done
`,
    `# Project Archive

## Old Section

- [x] Existing done (archived 2026-06-01)
`
  );

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const archive = await readFile(workspace.archivePath, "utf8");

  assert.match(archive, /Existing done/);
  assert.match(archive, /## New Section/);
  assert.match(archive, /New done/);
});

test("does not add duplicate archive entries on repeated run", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done one
- [x] Done two
`);

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const archiveAfterFirstRun = await readFile(workspace.archivePath, "utf8");

  await writeFile(workspace.planPath, `# Project

## Section

- [x] Done one
- [x] Done two
`, "utf8");

  await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });
  const archiveAfterSecondRun = await readFile(workspace.archivePath, "utf8");

  assert.equal(archiveAfterSecondRun, archiveAfterFirstRun);
});

test("preview does not change files or create backups", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);
  const before = await readFile(workspace.planPath, "utf8");

  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, preview: true, date });
  const after = await readFile(workspace.planPath, "utf8");

  assert.equal(result.archivedTasks.length, 1);
  assert.equal(after, before);
  assert.equal(await fileExists(workspace.archivePath), false);
  assert.equal(await fileExists(`${workspace.planPath}.bak`), false);
});

test("creates backups before writing", async () => {
  const workspace = await createWorkspace(
    `# Project

## Section

- [x] Done
`,
    `# Project Archive
`
  );

  const originalPlan = await readFile(workspace.planPath, "utf8");
  const originalArchive = await readFile(workspace.archivePath, "utf8");
  const result = await archiveCompletedTasks({ planPath: workspace.planPath, keepRecent: 0, date });

  assert.equal(await readFile(result.planBackupPath!, "utf8"), originalPlan);
  assert.equal(await readFile(result.archiveBackupPath!, "utf8"), originalArchive);
});

test("demo analysis still does not modify PROJECT_PLAN.md", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
- [ ] Open
`);
  const before = await readFile(workspace.planPath, "utf8");

  await parseProjectPlanFile(workspace.planPath);

  const after = await readFile(workspace.planPath, "utf8");
  assert.equal(after, before);
});

async function createWorkspace(planMarkdown: string, archiveMarkdown?: string): Promise<{
  root: string;
  planPath: string;
  archivePath: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-"));
  const planPath = join(root, "PROJECT_PLAN.md");
  const archivePath = join(root, "PROJECT_ARCHIVE.md");

  await writeFile(planPath, planMarkdown, "utf8");

  if (archiveMarkdown !== undefined) {
    await writeFile(archivePath, archiveMarkdown, "utf8");
  }

  return { root, planPath, archivePath };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }

    throw error;
  }
}

