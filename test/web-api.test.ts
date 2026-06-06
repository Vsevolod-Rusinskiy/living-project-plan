import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyArchive, previewArchive, readProjectState } from "../src/web/app.js";

test("GET /api/plan returns project structure", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
- [ ] Open
`);

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.projectTitle, "Project");
    assert.equal(plan.progressPercent, 50);
    assert.equal(plan.progressBar, "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
    assert.equal(plan.archivedCompletedTaskCount, 0);
    assert.equal(plan.sections[0].sections[0].title, "Section");
    assert.equal(plan.sections[0].sections[0].tasks[0].lineStart, 5);
    assert.equal(plan.sections[0].sections[0].tasks[0].status, "completed");
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("GET /api/plan includes archive when it exists", async () => {
  const workspace = await createWorkspace(
    `# Project

## Section

- [ ] Open
`,
    `# Project Archive

## Section

- [x] Archived done (archived 2026-06-06)
`
  );

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.archivedCompletedTaskCount, 1);
    assert.equal(plan.progressPercent, 50);
    assert.equal(plan.sections[0].sections[0].progressPercent, 50);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("GET /api/plan works without archive", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);

  try {
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(plan.archivedCompletedTaskCount, 0);
    assert.equal(plan.progressPercent, 100);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/preview does not change files", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Old done
- [x] Recent done
`);
  const before = await readFile(workspace.planPath, "utf8");

  try {
    const result = await previewArchive(workspace.planPath, workspace.archivePath, 1);
    const after = await readFile(workspace.planPath, "utf8");

    assert.equal(result.movedTasks, 1);
    assert.equal(after, before);
    assert.equal(await fileExists(workspace.archivePath), false);
    assert.equal(await fileExists(`${workspace.planPath}.bak`), false);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/apply moves tasks and updates plan state", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Old done
- [x] Recent done
- [ ] Open
`);

  try {
    const result = await applyArchive(workspace.planPath, workspace.archivePath, 1);
    const planMarkdown = await readFile(workspace.planPath, "utf8");
    const archiveMarkdown = await readFile(workspace.archivePath, "utf8");
    const plan = await readProjectState(workspace.planPath, workspace.archivePath);

    assert.equal(result.movedTasks, 1);
    assert.match(planMarkdown, /Recent done/);
    assert.match(planMarkdown, /Open/);
    assert.doesNotMatch(planMarkdown, /Old done/);
    assert.match(archiveMarkdown, /Old done/);
    assert.equal(plan.archivedCompletedTaskCount, 1);
    assert.equal(plan.progressPercent, 67);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

test("POST /api/archive/apply no-op does not create backup", async () => {
  const workspace = await createWorkspace(`# Project

## Section

- [x] Done
`);

  try {
    const result = await applyArchive(workspace.planPath, workspace.archivePath, 3);
    const planAfter = await readFile(workspace.planPath, "utf8");

    assert.equal(result.movedTasks, 0);
    assert.equal(result.changed, false);
    assert.equal(result.message, "No changes required. No files changed, no backups created.");
    assert.match(planAfter, /Done/);
    assert.equal(await fileExists(workspace.archivePath), false);
    assert.equal(await fileExists(`${workspace.planPath}.bak`), false);
  } finally {
    await rm(workspace.root, { recursive: true, force: true });
  }
});

async function createWorkspace(planMarkdown: string, archiveMarkdown?: string): Promise<{
  root: string;
  planPath: string;
  archivePath: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "living-project-plan-web-"));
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
