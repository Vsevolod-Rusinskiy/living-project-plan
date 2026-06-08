# Product Spec

## Product Name

Living Project Plan

## Problem

Markdown project plans are easy to create but hard to keep current. During active development, especially when a developer works with an AI agent in Cursor or Codex, the plan can drift away from reality:

- completed tasks stay open;
- new follow-up tasks are not added;
- old completed items clutter the document;
- progress is hard to estimate manually;
- AI agents may receive too much irrelevant context or miss important plan items.

Living Project Plan solves this by treating the Markdown plan as a living document. It parses the plan, calculates progress, retrieves relevant plan fragments, asks AI to propose updates, and applies changes only after user confirmation.

## Target User

The primary user is a developer who:

- works on a software project with an AI coding assistant;
- keeps a project plan in Markdown;
- wants a lightweight local tool instead of a cloud project management system;
- prefers explicit review before AI changes files;
- wants progress visibility without maintaining a separate tracker.

Secondary users may include students, solo builders, technical course participants, and small teams using Markdown-first workflows.

## Core User Scenario

1. The user has a repository with `PROJECT_PLAN.md`.
2. The file contains tasks and subtasks as a Markdown checkbox list.
3. The user opens the local Living Project Plan web app.
4. The app reads `PROJECT_PLAN.md`.
5. The app parses the Markdown into a task tree.
6. The app calculates progress for each block and the entire project.
7. The user sees visual progress, including green square indicators.
8. The user writes a short note about completed work.
9. The app uses embeddings and vector search to find related tasks.
10. The app sends only relevant plan fragments and the work note to AI.
11. AI returns a structured proposal:
    - tasks to mark as completed;
    - tasks to add;
    - tasks to keep open;
    - reasoning and sources.
12. The user reviews the proposal.
13. If the user confirms, the app updates `PROJECT_PLAN.md`.
14. The app moves old completed tasks to `PROJECT_ARCHIVE.md` when needed.
15. The app recalculates progress after the update.

## MVP Scope

The MVP includes:

- local web application;
- one local project;
- one `PROJECT_PLAN.md`;
- Markdown checkbox parsing;
- nested tasks and subtasks;
- equal task weights;
- progress calculation for each block and the whole project;
- green square visual progress;
- `PROJECT_ARCHIVE.md`;
- logic for keeping only active tasks and a few recently completed tasks in the main plan;
- work note input;
- embeddings for plan items;
- RAG search for related tasks;
- AI-generated patch proposal;
- user confirmation before writing changes;
- Markdown file update after confirmation;
- source display for retrieved plan fragments.

Current MVP implementation status: complete for local educational submission. The implemented MVP uses a local Express web app, PostgreSQL with pgvector, Ollama embeddings, local Ollama proposal preview, and deterministic safe apply after explicit confirmation.

## Out Of Scope

The MVP does not include:

- Cursor extension;
- VS Code extension;
- automatic analysis of the whole source code;
- GitHub integration;
- registration or login;
- cloud SaaS;
- multiple projects;
- multi-user collaboration;
- complex roles and permissions;
- payments;
- production deployment;
- automatic writes without confirmation;
- weighted tasks;
- task dependencies;
- calendar planning;
- notifications;
- issue tracker synchronization.

## Edge Cases

### Missing `PROJECT_PLAN.md`

The app should show a clear message that the plan file was not found and explain the expected filename.

### Empty Plan

The app should show zero tasks and allow the user to create or paste an initial plan in a later phase. For MVP, direct editing may be deferred.

### Invalid Markdown

The parser should tolerate normal Markdown around checkbox lists. Unknown blocks should be preserved when writing the file back.

### Mixed Checkbox Styles

The parser should support common checkbox forms:

- `- [ ] Task`;
- `- [x] Task`;
- `- [X] Task`.

### Nested Task Ambiguity

Indentation determines parent-child relationships. If indentation is inconsistent, the parser should still produce a best-effort tree and surface a warning.

### Parent Task With Completed Children

Progress should be calculated from leaf tasks or from all child tasks according to the Phase 1 implementation decision. The MVP should document the chosen rule and apply it consistently.

### Completed Task With Open Subtasks

The app should flag this as inconsistent. A parent marked complete while children are open should not silently hide unfinished work.

### Duplicate Task Titles

Tasks should have stable internal IDs derived from position and content. Duplicate titles are allowed but should be distinguishable in sources and proposals.

### AI Suggests Unsafe Changes

The app must not write changes automatically. The user must review and confirm proposed updates.

For the implemented MVP, AI proposal apply is limited to completing existing open checkbox tasks and adding new open tasks at an existing section level. The app rejects deletion, movement, text edits, heading changes, unknown task IDs, stale previews, expired proposals, and repeated apply.

### Low RAG Relevance

If retrieved chunks have weak relevance, the app should tell the user that the proposal may be incomplete and ask for more detail.

### Archive Conflicts

If `PROJECT_ARCHIVE.md` already contains similar completed tasks, the archive manager should avoid duplicate entries where possible.

## MVP Readiness Criteria

The MVP is ready when:

- the app can read a local `PROJECT_PLAN.md`;
- nested checkbox tasks are parsed into a task tree;
- progress is calculated and displayed for the full project and major blocks;
- completed and active tasks are visually distinguishable;
- green square progress indicators are shown;
- old completed tasks can be moved to `PROJECT_ARCHIVE.md`;
- the user can enter a short work note;
- related tasks are retrieved through vector search;
- retrieved sources are displayed to the user;
- AI returns a structured patch proposal;
- the user can accept or reject the proposal;
- accepted proposals update `PROJECT_PLAN.md`;
- progress is recalculated after updates;
- the app preserves unrelated Markdown content as much as possible;
- no file is changed without explicit user confirmation.

Final MVP readiness status: satisfied for local use. Remaining limitations are documented in `README.md`.
