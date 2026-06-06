# DEV_NOTES.md

## Current Phase

Phase 2 - archive logic.

## Current Task

Add safe archiving for old completed leaf tasks from `PROJECT_PLAN.md` into `PROJECT_ARCHIVE.md`.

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
- Empty sections are displayed as `0%`.
- Empty sections do not contribute to parent section or project progress.
- Phase 2 archives only completed leaf tasks.
- Inside each section, the archive command keeps the last `N` completed leaf tasks in `PROJECT_PLAN.md`.
- The default `keepRecent` value is `3`.
- Open tasks are never archived.
- Parent tasks with children are not archived as task entries; completed parents may be removed only when all children were removed.
- `PROJECT_ARCHIVE.md` is created with `# Project Archive` if missing.
- Archive entries include source section title, task text, and archive date in `YYYY-MM-DD` format.
- Archive apply mode creates `PROJECT_PLAN.md.bak` before writing.
- Archive apply mode creates `PROJECT_ARCHIVE.md.bak` when the archive already exists.
- Archive preview mode performs no writes and creates no backups.

## Experiments

- Checked the CLI output against `data/workspace/PROJECT_PLAN.md`.
- Performed final Phase 1 verification for nesting, order, source line numbers, read-only analysis, empty sections, rounding, progress bars, and architecture scope.
- Checked `npm run archive:preview -- --keep-recent 3` against the demo plan.

## Problems

- `node --test` did not accept the original quoted glob reliably, so the test script now runs the compiled `dist/test` directory.
- Lint is not configured yet; Phase 1 only runs tests and TypeScript typecheck.
- Lint is still not configured; Phase 2 runs tests and TypeScript typecheck.
- No Phase 3 work has started.

## Next Steps

- Review Phase 2 archive behavior and output format.
- Start Phase 3 local web UI only after an explicit user command.

## Completed Work

- Created initial project documentation files.
- Defined MVP scope, out-of-scope items, architecture, data model, RAG pipeline, and implementation phases.
- Initialized a minimal TypeScript project.
- Added demo `data/workspace/PROJECT_PLAN.md`.
- Implemented Markdown parsing for headings and nested checkbox tasks.
- Implemented progress calculation and 10-square progress bars.
- Added CLI demo command.
- Added tests for flat tasks, nested tasks, complete sections, zero-progress sections, empty sections, rounding, progress bars, and read-only analysis.
- Added final verification tests for deeper nesting, task order, source line numbers, empty-section exclusion from parent/project progress, and progress bar boundary values.
- Ran `npm run typecheck` successfully.
- Ran `npm test` successfully.
- Ran `npm run demo` successfully.
- Implemented archive planning and apply logic.
- Added archive and archive preview CLI commands.
- Added archive tests for old completed leaf tasks, open tasks, keep-recent behavior, `N = 0`, fewer completed tasks than `N`, nested tasks, empty sections, archive creation, appending, duplicate prevention, preview safety, backups, and read-only demo analysis.
- Ran `npm test` successfully with 24 passing tests.
- Ran `npm run typecheck` successfully.
- Ran `npm run archive:preview -- --keep-recent 3` successfully.
