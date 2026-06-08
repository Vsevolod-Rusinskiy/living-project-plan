# Implementation Plan

Implementation should move one phase at a time. Do not start the next phase without an explicit user command.

## Phase 0 - Documentation

Status: completed.

### Goal

Create the project documentation structure and define the MVP before writing application code.

### Tasks

- Create root documentation files.
- Create `docs/` documentation files.
- Define product scope.
- Define architecture.
- Define preliminary data model.
- Define RAG pipeline.
- Define phased implementation plan.

### Done Criteria

- `AGENTS.md` exists with instructions for AI agents.
- `DEV_NOTES.md` exists with current phase notes.
- `PROMPT_LOG.md` exists with a reusable template.
- `README.md` exists with a short project overview.
- `docs/PRODUCT_SPEC.md` defines problem, users, scope, edge cases, and MVP readiness.
- `docs/ARCHITECTURE.md` explains system flow and component boundaries.
- `docs/DATA_MODEL.md` defines preliminary entities.
- `docs/RAG_PIPELINE.md` explains retrieval and AI context flow.
- `docs/IMPLEMENTATION_PLAN.md` defines all implementation phases.

### Do Not Do In This Phase

- Do not create the app.
- Do not install dependencies.
- Do not scaffold Next.js or any other framework.
- Do not implement parser logic.
- Do not call AI APIs.

## Phase 1 - Markdown Parser And Progress Calculation

Status: completed.

### Goal

Read `PROJECT_PLAN.md`, parse nested checkbox tasks, build a task tree, and calculate equal-weight progress.

### Tasks

- Define supported Markdown checkbox syntax.
- Implement file reading for `PROJECT_PLAN.md`.
- Parse open and completed checkbox items.
- Infer nesting from indentation.
- Preserve source line numbers.
- Build an in-memory task tree.
- Calculate progress for task blocks and the full project.
- Decide and document how parent and leaf task progress is counted.
- Add tests for nested tasks, completed tasks, empty plans, and inconsistent indentation.

### Done Criteria

- A sample `PROJECT_PLAN.md` can be parsed.
- Nested task relationships are represented correctly.
- Progress is calculated consistently.
- Parser warnings are available for ambiguous input.
- Tests cover core parser and progress behavior.

### Do Not Do In This Phase

- Do not build the full web UI.
- Do not implement archiving.
- Do not create embeddings.
- Do not call AI.
- Do not support multiple projects.

## Phase 2 - Archive Logic

Status: completed.

### Goal

Move older completed tasks from `PROJECT_PLAN.md` to `PROJECT_ARCHIVE.md` while keeping the main plan focused.

### Tasks

- Define what counts as "recently completed" for MVP.
- Detect completed tasks eligible for archive.
- Prevent archiving tasks with open subtasks.
- Preserve useful parent context in archive entries.
- Create `PROJECT_ARCHIVE.md` if it does not exist.
- Update `PROJECT_PLAN.md` only after confirmation in later UI flow.
- Add tests for archive candidates and Markdown preservation.

### Done Criteria

- Archive candidates can be identified deterministically.
- Archive output format is documented.
- Old completed tasks can be moved without losing context.
- Active tasks remain in the main plan.
- Tests cover archive edge cases.

### Do Not Do In This Phase

- Do not implement AI proposals.
- Do not create embeddings.
- Do not build advanced UI.
- Do not automatically archive without user approval in final workflows.

## Phase 3 - Local Web UI

Status: completed.

### Goal

Build a local web interface for reading the plan, showing progress, and entering a work note.

### Tasks

- Choose a minimal local web app structure.
- Display the parsed task tree.
- Display progress per block and for the whole project.
- Add green square progress indicators.
- Add a work note input field.
- Show parser warnings and file status.
- Add a confirmation surface for future write operations.

### Done Criteria

- User can open the app locally.
- `PROJECT_PLAN.md` is visible as structured tasks.
- Progress is easy to understand.
- Work note input exists.
- UI does not write files without confirmation.

### Do Not Do In This Phase

- Do not add cloud hosting.
- Do not add login.
- Do not add multiple projects.
- Do not implement semantic search unless explicitly moved into this phase.

## Phase 4 - Database And Embeddings

Status: completed.

### Goal

Store parsed data and embeddings locally so plan chunks can be searched semantically.

### Tasks

- Choose local storage for MVP.
- Store document metadata.
- Store task nodes or rebuildable task references.
- Create chunks from task nodes and subtrees.
- Generate embeddings for chunks.
- Track content hashes to avoid unnecessary re-embedding.
- Rebuild index after confirmed plan updates.

### Done Criteria

- Active plan chunks are indexed.
- Embeddings are stored locally.
- Stale chunks can be detected or rebuilt.
- Index can be regenerated from `PROJECT_PLAN.md`.

### Do Not Do In This Phase

- Do not add cloud database services.
- Do not index the full source code.
- Do not implement AI patch proposals yet.
- Do not support multiple projects.

## Phase 5 - Semantic Search

Status: completed.

### Goal

Use a work note to retrieve the most relevant task chunks from the plan.

### Tasks

- Embed the user's work note.
- Search indexed chunks by vector similarity.
- Return top-k related tasks.
- Include source metadata and relevance scores.
- Handle low relevance results.
- Display retrieved sources in the UI.
- Add tests or fixtures for retrieval behavior where practical.

### Done Criteria

- Work notes return relevant plan tasks.
- Retrieved sources are visible to the user.
- Low-confidence retrieval is clearly marked.
- Retrieval does not require sending the full plan to AI.

### Do Not Do In This Phase

- Do not let AI modify files.
- Do not hide source evidence from the user.
- Do not add automatic codebase analysis.
- Do not implement production-scale search infrastructure.

## Phase 6 - AI Patch Proposals

Status: completed for MVP. Implemented as Phase 6A preview, Phase 6A.1 proposal calibration, and Phase 6B safe selected apply.

### Goal

Use retrieved context and a work note to ask AI for a structured proposal to update the plan.

### Tasks

- Design the AI prompt.
- Define the expected JSON response schema.
- Send work note and retrieved chunks to AI.
- Validate AI JSON.
- Map AI recommendations to known task IDs.
- Display proposed task closures, additions, and keep-open decisions.
- Require user confirmation before writing files.
- Apply confirmed changes to Markdown.
- Recalculate progress after applying changes.

### Done Criteria

- AI returns structured patch proposals.
- Invalid proposals are rejected or flagged.
- User can accept or reject the proposal.
- Accepted changes update `PROJECT_PLAN.md`.
- Progress updates after file write.
- Sources are shown for AI recommendations.

### Do Not Do In This Phase

- Do not write files without confirmation.
- Do not let AI reference unknown tasks without validation.
- Do not send unrelated files to AI.
- Do not add GitHub integration.

## Phase 7 - UX Polish, Edge Cases, README

Status: completed for MVP submission readiness.

### Goal

Improve reliability, clarify user-facing flows, and update documentation for MVP usage.

### Tasks

- Improve empty and error states.
- Improve display of parser warnings.
- Polish progress indicators.
- Add better confirmation and diff views.
- Review archive edge cases.
- Update README with setup and usage instructions.
- Document known limitations.
- Run full tests, lint, and typecheck if configured.

### Done Criteria

- MVP can be used end to end locally.
- Main workflows are documented.
- Edge cases have clear behavior.
- README explains how to run and use the app.
- Tests and checks pass where configured.

### Do Not Do In This Phase

- Do not add production deployment.
- Do not add payments.
- Do not add user accounts.
- Do not add multiple projects unless a new phase is explicitly approved.
- Do not expand beyond MVP scope.
