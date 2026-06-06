import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProjectPlan, parseProjectPlanFile } from "../src/parser.js";
import { progressBar } from "../src/progress.js";

test("parses ordinary tasks without nesting", () => {
  const plan = parseProjectPlan(`# Project

## Basic

- [x] Done
- [ ] Open
`);

  const section = plan.sections[0]!.children[0]!;

  assert.equal(section.title, "Basic");
  assert.equal(section.tasks.length, 2);
  assert.equal(section.tasks[0]!.title, "Done");
  assert.equal(section.tasks[0]!.status, "completed");
  assert.equal(section.tasks[1]!.status, "open");
  assert.equal(section.progressPercent, 50);
});

test("parses nested tasks and calculates parent progress from children", () => {
  const plan = parseProjectPlan(`# Project

## Parser

- [ ] Parent task
  - [x] Child one
  - [ ] Child two
`);

  const parent = plan.sections[0]!.children[0]!.tasks[0]!;

  assert.equal(parent.children.length, 2);
  assert.equal(parent.progressPercent, 50);
  assert.equal(plan.progressPercent, 50);
});

test("calculates a fully completed section", () => {
  const plan = parseProjectPlan(`# Project

## Complete

- [x] Done one
- [x] Done two
`);

  assert.equal(plan.sections[0]!.children[0]!.progressPercent, 100);
  assert.equal(plan.progressPercent, 100);
});

test("calculates a zero progress section", () => {
  const plan = parseProjectPlan(`# Project

## Not Started

- [ ] Task one
- [ ] Task two
`);

  assert.equal(plan.sections[0]!.children[0]!.progressPercent, 0);
  assert.equal(plan.progressPercent, 0);
});

test("handles empty sections as zero progress", () => {
  const plan = parseProjectPlan(`# Project

## Empty
`);

  assert.equal(plan.sections[0]!.children[0]!.progressPercent, 0);
  assert.equal(plan.progressPercent, 0);
});

test("rounds progress to the nearest whole percent", () => {
  const plan = parseProjectPlan(`# Project

## Rounding

- [x] Done
- [ ] Open one
- [ ] Open two
`);

  assert.equal(plan.sections[0]!.children[0]!.progressPercent, 33);
  assert.equal(plan.progressPercent, 33);
});

test("renders progress bars for 0, 50 and 100 percent", () => {
  assert.equal(progressBar(0), "⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜");
  assert.equal(progressBar(50), "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
  assert.equal(progressBar(100), "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩");
});

test("does not modify PROJECT_PLAN.md during analysis", async () => {
  const path = "data/workspace/PROJECT_PLAN.md";
  const before = await readFile(path, "utf8");

  await parseProjectPlanFile(path);

  const after = await readFile(path, "utf8");
  assert.equal(after, before);
});

