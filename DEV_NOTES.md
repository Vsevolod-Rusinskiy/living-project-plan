# DEV_NOTES.md

## Current Phase

Phase 6B - safe proposal application after explicit confirmation.

## Current Task

Apply selected AI proposal changes safely after explicit user confirmation.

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
- Demo progress automatically includes completed tasks from `PROJECT_ARCHIVE.md` when the archive exists.
- Archived completed tasks are counted by source section title for MVP.
- Archiving old completed leaf tasks must not reduce project or section progress.
- Archive apply mode is a no-op when there are no tasks to move: it does not write files and does not create backups.
- `npm run verify` runs the full automated Phase 1/Phase 2 check suite: tests followed by TypeScript typecheck.
- Backup files matching `*.bak` are ignored by Git.
- Phase 3 uses a minimal Express server on TypeScript.
- The frontend is static HTML, CSS, and vanilla JavaScript.
- No React, Next.js, Vue, Vite, database, Supabase, embeddings, AI API, or RAG are used in Phase 3.
- `GET /api/plan` is read-only and includes archive-aware progress when `PROJECT_ARCHIVE.md` exists.
- `POST /api/archive/preview` is read-only and creates no backups.
- `POST /api/archive/apply` is the only web API endpoint that can write files, and only when the user confirms through the UI.
- Web API handlers reuse existing parser, archive-progress, progress bar, and archive modules.
- The UI is local-only and served at `http://localhost:3000` through `npm run web`.
- Phase 4 uses PostgreSQL with pgvector via Docker Compose.
- Phase 4 uses a minimal SQL layer through `pg`, not a heavyweight ORM.
- The minimum database tables are `projects` and `task_chunks`.
- One task node equals one chunk.
- Empty sections are not indexed.
- `PROJECT_ARCHIVE.md` is not indexed in Phase 4.
- The fake embedding provider is deterministic and used by default for tests/local development.
- The OpenAI embedding provider uses only the embeddings endpoint and requires `OPENAI_API_KEY`.
- Automated checks use `EMBEDDING_PROVIDER=fake`.
- Local manual semantic checks now use `EMBEDDING_PROVIDER=ollama`, `EMBEDDING_MODEL=nomic-embed-text-v2-moe`, and `EMBEDDING_DIMENSIONS=768`.
- `FakeEmbeddingProvider` supports configured dimensions and remains deterministic/offline.
- `OpenAIEmbeddingProvider` passes configured `dimensions` to the embeddings endpoint and never logs API keys.
- `OllamaEmbeddingProvider` uses local `POST /api/embed`, requires no API key, and is selected only with `EMBEDDING_PROVIDER=ollama`.
- Default Ollama base URL is `http://localhost:11434`.
- PostgreSQL stores task embeddings as `vector(768)` for the local Ollama MVP profile.
- `task_chunks` stores embedding provider, model, and dimensions so search can reject mismatched index/search settings.
- Changing provider, model, or dimensions requires reindexing with `npm run index:reset`.
- `npm run index:reset` deletes chunks only for the demo project and does not touch Markdown files or other project records.
- Phase 5 semantic search is read-only and searches existing indexed task chunks.
- Phase 5 does not auto-index before search.
- Phase 5 does not write `PROJECT_PLAN.md` or `PROJECT_ARCHIVE.md`.
- Phase 5 does not close tasks, add tasks, or apply AI proposals.
- `npm run search` embeds a required `--query` and returns top-k related tasks from pgvector.
- `POST /api/search` powers the local UI related task search block.
- Search results include task text, task path, source file, source line, section title, status, and similarity.
- Embedding provider/model must match the indexed chunks; dimension mismatch errors ask the user to rebuild the index with compatible settings.
- Phase 6A AI patch proposals are preview-only.
- Phase 6A does not apply proposed changes to Markdown.
- Phase 6A has no Apply button and creates no backups.
- `LLM_PROVIDER=fake` is used for automated tests.
- `LLM_PROVIDER=ollama` uses local `POST /api/chat` with `stream: false`, `think: false`, configured `LLM_NUM_PREDICT`, and structured JSON schema output.
- Default local proposal model is `qwen3.5:4b`.
- Default local proposal generation budget is `LLM_NUM_PREDICT=2048`.
- Ollama proposal preview sends only compact retrieved task context: chunk id, task text, section title, and similarity.
- Ollama proposal preview makes one repair retry for empty, incomplete, or invalid JSON, then returns safe response diagnostics if JSON is still invalid.
- Phase 6A.1 adds deterministic preview calibration after runtime validation, limited to retrieved task chunks only.
- Explicit completion evidence can move a retrieved task into `completeTaskIds`; insufficient or pending evidence keeps tasks open.
- Pending evidence is scoped to the matching note clause so one pending sentence does not cancel a separate completed task.
- Preview `sources` now means all retrieved sources shown to the user.
- Preview `evidenceUsedByModel` shows only sources explicitly referenced by the model through `sourceChunkIds`.
- Proposal preview responses include applied `topK` and `minSimilarity`.
- Proposal validation rejects unknown retrieved chunk IDs and empty created task text.
- If retrieval finds no sufficiently relevant tasks, the proposal service does not call the LLM.
- Phase 6B apply supports only completing existing open tasks and creating new open section-level tasks.
- Phase 6B does not delete tasks, edit existing task text, move tasks, change headings, archive tasks, or apply changes automatically.
- Proposal preview is stored server-side in an in-memory `ProposalStore` with a 15-minute TTL.
- Apply requests must reference a stored `proposalId`; arbitrary client-sent proposal JSON is not accepted for writes.
- Preview stores a hash of `PROJECT_PLAN.md`; apply rejects stale previews if the file changed after preview.
- Successful apply creates `PROJECT_PLAN.md.bak`, writes through a temporary file plus rename, and never writes `PROJECT_ARCHIVE.md`.
- Selected complete task ids must be present in the stored proposal `completeTaskIds`.
- Selected create task indexes must point to stored proposal `createTasks`.
- Create tasks are limited to existing section titles with `parentTaskId=null` in the MVP.
- Nested create tasks from proposals are rejected until a safe insertion policy is designed.
- After successful apply, the existing indexing service is called for the demo project.
- If reindex fails after Markdown write, the API returns a warning and suggests `npm run index:reset`.
- `npm run verify:db` is a separate real PostgreSQL + pgvector smoke test and is intentionally not part of `npm run verify`.
- `verify:db` uses `FakeEmbeddingProvider`, temporary Markdown files, and a unique temporary project id.
- `verify:db` cleans temporary database rows and temporary files in `finally`.

## Experiments

- Checked the CLI output against `data/workspace/PROJECT_PLAN.md`.
- Performed final Phase 1 verification for nesting, order, source line numbers, read-only analysis, empty sections, rounding, progress bars, and architecture scope.
- Checked `npm run archive:preview -- --keep-recent 3` against the demo plan.
- Verified manual archive flow on the demo plan: project progress stayed at `47%` before and after archiving.
- Verified repeated archive apply reports no changes and creates no new backups.
- Added an automated integration test that replaces the manual archive smoke-test sequence.
- Checked the Phase 3 dashboard in the in-app browser.
- Checked archive preview from the UI in the current demo state.
- Verified Phase 4 provider/indexing behavior with automated tests using fake embeddings and an in-memory repository.
- Added a real database smoke test command for PostgreSQL + pgvector integration.
- Attempted `npm run verify:db`; local PostgreSQL answered, but the `living_project_plan` role was missing. Run `npm run db:up` and `npm run db:migrate` against the compose database before `npm run verify:db`.
- Diagnosed PostgreSQL connection issue: local PostgreSQL was listening on `127.0.0.1:5432`, while the Docker container was also published on host port `5432`. The app connected to the local server instead of the compose container.
- Moved the project PostgreSQL host port to `5433` while keeping container port `5432`.
- Synced `docker-compose.yml`, `.env.example`, local `.env`, and default `DATABASE_URL` to use host port `5433`.
- Added lightweight `.env` loading in `src/config.ts`.
- Recreated only the compose container with `npm run db:down` and `npm run db:up`; the project volume did not need deletion.
- Confirmed `npm run db:migrate`, `npm run verify:db`, two `npm run index` runs, and `npm run verify` all pass.
- Added controlled-vector tests for Phase 5 semantic search ranking, top-k filtering, min-similarity filtering, source metadata, status metadata, read-only behavior, and dimension mismatch handling.
- Extended `verify:db` to run a real pgvector semantic retrieval smoke check after indexing.
- Added Phase 5.5 tests for explicitly configured fake embeddings and offline index/search dimensions.
- Added a local schema migration from earlier 1536-dimensional chunks to `vector(256)`, then a follow-up migration to `vector(768)` for `nomic-embed-text-v2-moe`.
- Verified real Ollama model dimension: `nomic-embed-text-v2-moe` returns 768-dimensional vectors.
- Added Phase 6A proposal preview with fake/Ollama LLM providers and offline tests.
- Diagnosed real Ollama proposal preview instability caused by empty or truncated structured JSON responses.
- Diagnosed a real `qwen3.5:4b` schema violation where the model returned numeric `confidence: 0.9` instead of the required string enum.
- Added safe Ollama response diagnostics for invalid proposal JSON.
- Added offline mock tests for Ollama `think: false`, schema format, `num_predict`, prompt requirements, and one retry.
- Verified real `npm run propose -- --note "Implemented semantic search. AI proposals are not implemented yet."` with local Ollama after strengthening the prompt and repair retry.
- Added Phase 6A.1 prompt examples for explicit completion, explicit pending work, and vague notes.
- Added deterministic offline tests for completion calibration, pending calibration, vague notes, neighboring task safety, min-similarity filtering, source metadata, and Markdown read-only behavior.
- Added Phase 6B proposal store and safe application tests for TTL, repeated apply prevention, stale preview protection, no-op behavior, checkbox-only completion, section-level create task insertion, backup safety, archive preservation, reindex invocation, and API handler validation.

## Problems

- `node --test` did not accept the original quoted glob reliably, so the test script now runs the compiled `dist/test` directory.
- Lint is not configured yet; Phase 1 only runs tests and TypeScript typecheck.
- Lint is still not configured; Phase 2 runs tests and TypeScript typecheck.
- Manual archive smoke testing is no longer required for every run; use `npm run verify`.
- Browser/API tests avoid opening a listening socket in the test runner because sandboxed tests cannot bind localhost; they test the same endpoint JSON contracts through exported web handlers.
- Database-backed indexing requires PostgreSQL to be running. Use `npm run db:up` and `npm run db:migrate` before `npm run index`.
- Database smoke testing requires PostgreSQL to be running. Use `npm run db:up` and `npm run db:migrate` before `npm run verify:db`.
- Automated tests do not require PostgreSQL or `OPENAI_API_KEY`.
- Phase 5 search requires existing chunks. Run `npm run index` before `npm run search` or using the UI search panel.
- Fake embeddings are not semantically meaningful; use OpenAI embeddings manually when checking retrieval quality.
- OpenAI embeddings are not used by automated tests and should not be run without a local `.env` API key.
- Ollama embeddings are not used by automated tests and require a local Ollama server plus pulled model for manual checks.
- Ollama proposal preview requires local Ollama plus `qwen3.5:4b` for real manual checks.
- Local Ollama chat models may still return invalid JSON after retry; the command now reports concise response diagnostics and suggests increasing `LLM_NUM_PREDICT` when output is truncated.
- Deterministic preview calibration is intentionally conservative; only the Phase 6B application service can write selected, validated changes.
- Phase 6B supports section-level task creation only. Proposal create tasks with `parentTaskId` are rejected.

## Next Steps

- Review Phase 6B safe apply behavior in the local UI.
- Start Phase 7 only after an explicit user command.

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
- Added archive-aware progress tests for project and section progress before/after archiving, demo behavior with and without archive, no-op repeated archive, and duplicate protection.
- Ran `npm test` successfully with 24 passing tests.
- Ran `npm run typecheck` successfully.
- Ran `npm run archive:preview -- --keep-recent 3` successfully.
- Ran `npm test` successfully with 29 passing tests.
- Ran `npm run typecheck` successfully.
- Added a full temporary-directory archive integration test covering archive creation, backups, open-task preservation, moved completed leaves, archive-aware progress stability, no-op repeat behavior, and duplicate prevention.
- Added `npm run verify`.
- Ran `npm run verify` successfully with 30 passing tests and TypeScript typecheck.
- Added local Express app and `npm run web`.
- Added `GET /api/plan`.
- Added `POST /api/archive/preview`.
- Added `POST /api/archive/apply`.
- Added static dashboard in `public/`.
- Added API tests for plan loading, archive-aware plan state, preview safety, apply behavior, plan refresh after apply, and no-op apply safety.
- Ran `npm run verify` successfully with 36 passing tests and TypeScript typecheck.
- Started the local web server on `http://localhost:3000`.
- Added Docker Compose for PostgreSQL + pgvector.
- Added `.env.example` and ignored `.env`.
- Added database migration for `projects` and `task_chunks`.
- Added `db:up`, `db:down`, `db:migrate`, and `index` npm scripts.
- Added fake and OpenAI embedding providers.
- Added task chunk extraction and indexing service.
- Added PostgreSQL repository and in-memory test repository.
- Added `POST /api/index`.
- Added a small RAG index block to the local UI.
- Added tests for fake embeddings, indexing create/update/delete/no-duplicate behavior, empty section indexing, missing OpenAI key, and API index summary.
- Ran `npm run verify` successfully with 45 passing tests and TypeScript typecheck.
- Added `npm run verify:db`.
- Added a database smoke test covering PostgreSQL connection, pgvector extension, migration tables, initial indexing, repeat indexing without duplicates, changed task updates, removed task cleanup, empty section exclusion, and cleanup of temporary rows/files.
- Added search repository support for pgvector cosine similarity.
- Added `searchRelatedTasks` service.
- Added `npm run search`.
- Added `POST /api/search`.
- Added a read-only related task search panel to the local web UI.
- Extended `npm run verify:db` with semantic retrieval.
- Added configurable embedding dimensions.
- Updated fake and OpenAI embedding providers for configurable `EMBEDDING_DIMENSIONS`.
- Added `npm run index:reset`.
- Added migration `002_embedding_dimensions_256.sql`.
- Added migration `003_embedding_dimensions_768.sql`.
- Added provider/model/dimensions diagnostics to index and search CLI output.
- Added `OllamaEmbeddingProvider`.
- Added offline mock tests for Ollama batch requests, unavailable endpoint errors, missing model errors, and dimension mismatch errors.
- Added proposal LLM abstraction with fake and Ollama providers.
- Added structured proposal JSON schema and runtime validation.
- Added `createPatchProposal` service.
- Added `npm run propose`.
- Added `POST /api/proposals/preview`.
- Added read-only AI patch proposal preview UI block.
- Added structured-output hardening for Ollama proposal preview.
- Added proposal quality calibration and reliable retrieved source display.
- Added in-memory proposal preview store with TTL and `proposalId`.
- Added safe proposal application service for selected complete/create operations.
- Added `POST /api/proposals/apply`.
- Added UI checkboxes and explicit confirmation for selected proposal changes.
