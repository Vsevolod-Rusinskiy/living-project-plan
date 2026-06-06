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

test("calculates nested tasks across multiple supported depths", () => {
  const plan = parseProjectPlan(`# Project

## Deep

- [ ] Level 1
  - [ ] Level 2
    - [ ] Level 3
      - [x] Level 4 done
      - [ ] Level 4 open
`);

  const level1 = plan.sections[0]!.children[0]!.tasks[0]!;
  const level2 = level1.children[0]!;
  const level3 = level2.children[0]!;

  assert.equal(level3.progressPercent, 50);
  assert.equal(level2.progressPercent, 50);
  assert.equal(level1.progressPercent, 50);
  assert.equal(plan.progressPercent, 50);
});

test("preserves task order and source line numbers", () => {
  const plan = parseProjectPlan(`# Project

## Ordered

- [ ] First
- [x] Second
  - [ ] Second child A
  - [x] Second child B
- [ ] Third
`);

  const tasks = plan.sections[0]!.children[0]!.tasks;

  assert.deepEqual(
    tasks.map((task) => task.title),
    ["First", "Second", "Third"]
  );
  assert.deepEqual(
    tasks[1]!.children.map((task) => task.title),
    ["Second child A", "Second child B"]
  );
  assert.equal(tasks[0]!.lineStart, 5);
  assert.equal(tasks[1]!.lineStart, 6);
  assert.equal(tasks[1]!.children[0]!.lineStart, 7);
  assert.equal(tasks[1]!.children[1]!.lineStart, 8);
  assert.equal(tasks[2]!.lineStart, 9);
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

test("excludes empty sections from parent and project progress", () => {
  const plan = parseProjectPlan(`# Project

## Complete

- [x] Done

## Empty
`);

  const complete = plan.sections[0]!.children[0]!;
  const empty = plan.sections[0]!.children[1]!;

  assert.equal(complete.progressPercent, 100);
  assert.equal(empty.progressPercent, 0);
  assert.equal(plan.sections[0]!.progressPercent, 100);
  assert.equal(plan.progressPercent, 100);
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

test("renders progress bars for boundary percentages", () => {
  assert.equal(progressBar(0), "⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜");
  assert.equal(progressBar(1), "⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜");
  assert.equal(progressBar(49), "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
  assert.equal(progressBar(50), "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
  assert.equal(progressBar(51), "🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜");
  assert.equal(progressBar(99), "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩");
  assert.equal(progressBar(100), "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩");
});

test("does not modify PROJECT_PLAN.md during analysis", async () => {
  const path = "data/workspace/PROJECT_PLAN.md";
  const before = await readFile(path, "utf8");

  await parseProjectPlanFile(path);

  const after = await readFile(path, "utf8");
  assert.equal(after, before);
});
