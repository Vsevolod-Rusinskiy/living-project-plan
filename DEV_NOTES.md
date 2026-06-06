# DEV_NOTES.md

## Current Phase

Phase 1 - Markdown parser and progress calculation.

## Current Task

Create a minimal Node.js + TypeScript foundation for reading `PROJECT_PLAN.md`, parsing sections and checkbox tasks, calculating progress, rendering progress bars, and demonstrating the result through CLI.

## Decisions

- The project starts with documentation only.
- MVP is limited to a local web application for one project and one `PROJECT_PLAN.md`.
- Plan updates must require explicit user confirmation before writing to disk.
- Phase 1 uses minimal Node.js + TypeScript with no web framework.
- Tests use the built-in `node:test` runner.
- Markdown parser is line-based for the MVP and supports headings plus checkbox tasks.
- Task nesting is inferred from indentation.
- Leaf task progress is `100%` for `[x]` and `0%` for `[ ]`.
- Parent task progress is the rounded average of direct child task progress.
- Section progress is the rounded average of direct tasks and child sections.
- Empty sections are treated as `0%`.

## Experiments

- Checked the CLI output against `data/workspace/PROJECT_PLAN.md`.

## Problems

- `node --test` did not accept the original quoted glob reliably, so the test script now runs the compiled `dist/test` directory.
- Lint is not configured yet; Phase 1 only runs tests and TypeScript typecheck.

## Next Steps

- Review Phase 1 behavior and parser assumptions.
- Start Phase 2 archive logic only after an explicit user command.

## Completed Work

- Created initial project documentation files.
- Defined MVP scope, out-of-scope items, architecture, data model, RAG pipeline, and implementation phases.
- Initialized a minimal TypeScript project.
- Added demo `data/workspace/PROJECT_PLAN.md`.
- Implemented Markdown parsing for headings and nested checkbox tasks.
- Implemented progress calculation and 10-square progress bars.
- Added CLI demo command.
- Added tests for flat tasks, nested tasks, complete sections, zero-progress sections, empty sections, rounding, progress bars, and read-only analysis.
- Ran `npm run typecheck` successfully.
- Ran `npm test` successfully.
- Ran `npm run demo` successfully.
