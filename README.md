# Living Project Plan

Living Project Plan is a local AI tool for developers who keep a project plan in Markdown and want it to stay useful while real work is happening.

## Problem

Static project plans quickly become noisy. Completed tasks stay in the active document, new follow-up work is easy to forget, and manual progress updates take time. When a developer works with an AI coding agent, the plan can drift even faster because implementation details change during the session.

## Solution

Living Project Plan is a local AI-assisted workflow that:

- reads `PROJECT_PLAN.md`;
- parses nested Markdown checkbox tasks;
- calculates progress for tasks, sections, and the whole project;
- archives older completed tasks into `PROJECT_ARCHIVE.md`;
- indexes active tasks in PostgreSQL with pgvector;
- retrieves related plan items through RAG;
- uses local Ollama embeddings and a local Ollama LLM;
- generates a structured patch proposal from a short work note;
- applies selected changes only after explicit user confirmation.

The Markdown plan remains the source of truth. AI proposes changes, but deterministic application code writes files only after validation and confirmation.

## Key Features

- Nested Markdown checkbox parser with source line numbers.
- Equal-weight progress calculation.
- Green square progress bars for project, sections, and parent tasks.
- Archive preview and safe archive apply with backups.
- PostgreSQL + pgvector indexing for task chunks.
- Local semantic retrieval with Ollama embeddings.
- Read-only CLI proposal preview through `npm run propose`.
- Local web UI for plan review, archive actions, semantic search, proposal preview, and selected apply.
- Safe proposal application:
  - complete existing open tasks;
  - create new open section-level tasks;
  - reject unknown IDs, expired proposals, repeated apply, and stale previews.

## Architecture

```text
PROJECT_PLAN.md
  |
  v
Markdown parser
  |
  +--> Task tree + progress calculator
  |
  +--> Archive manager
  |
  +--> Chunk extraction
          |
          v
      Embeddings
          |
          v
      PostgreSQL + pgvector
          |
          v
      Semantic retrieval
          |
          v
      Ollama proposal preview
          |
          v
      User-selected safe apply
```

The local Express server exposes read and write APIs. Static HTML/CSS/vanilla JavaScript provide the UI. No React, Next.js, Supabase, cloud service, login, or deployment layer is used.

## RAG Pipeline

1. Parse `PROJECT_PLAN.md`.
2. Convert each task node into a searchable chunk.
3. Embed chunks with the configured embedding provider.
4. Store chunk metadata and vectors in PostgreSQL with pgvector.
5. Embed the user's work note.
6. Retrieve top-k related task chunks.
7. Send only the work note and retrieved task metadata to the local proposal LLM.
8. Validate the structured JSON proposal.
9. Show retrieved sources separately from model-referenced sources.

The local MVP profile uses:

- `EMBEDDING_PROVIDER=ollama`
- `EMBEDDING_MODEL=nomic-embed-text-v2-moe`
- `EMBEDDING_DIMENSIONS=768`
- `LLM_PROVIDER=ollama`
- `LLM_MODEL=qwen3.5:4b`

Automated tests use fake providers and stay offline.

## Safety Model

The safety model is intentionally conservative:

- `GET /api/plan`, search, archive preview, and proposal preview are read-only.
- CLI proposal preview is always read-only.
- AI never writes Markdown directly.
- Apply uses a server-side `proposalId`; the client cannot send arbitrary proposal JSON for file writes.
- Proposal previews expire after 15 minutes.
- A proposal can be applied only once.
- Apply checks that `PROJECT_PLAN.md` has not changed since preview.
- Unknown task IDs and unknown create-task indexes are rejected.
- Proposal apply supports only `[ ]` to `[x]` and new section-level `[ ]` tasks.
- Existing task text, headings, order, and indentation are preserved.
- `PROJECT_ARCHIVE.md` is not modified by AI proposal apply.
- Real writes create `PROJECT_PLAN.md.bak`.
- `PROJECT_PLAN.md` writes are atomic through a temporary file and rename.
- After successful apply, the task index is rebuilt.

## Tech Stack

- Node.js
- TypeScript
- Express
- HTML, CSS, vanilla JavaScript
- PostgreSQL
- pgvector
- Docker Compose for local database
- Ollama for local embeddings and local LLM checks
- Node built-in test runner

## Local Setup

Install dependencies:

```bash
npm install
```

Create local environment from `.env.example` if needed:

```bash
cp .env.example .env
```

Recommended local Ollama settings:

```env
DATABASE_URL=postgres://living_project_plan:living_project_plan@localhost:5433/living_project_plan
EMBEDDING_PROVIDER=ollama
EMBEDDING_MODEL=nomic-embed-text-v2-moe
EMBEDDING_DIMENSIONS=768
OLLAMA_BASE_URL=http://localhost:11434
LLM_PROVIDER=ollama
LLM_MODEL=qwen3.5:4b
LLM_NUM_PREDICT=2048
RETRIEVAL_TOP_K=5
RETRIEVAL_MIN_SIMILARITY=0.30
```

The project database uses host port `5433` to avoid conflicts with a local PostgreSQL server on `5432`.

## Commands

Run fast offline checks:

```bash
npm run verify
```

Start PostgreSQL:

```bash
npm run db:up
```

Run migrations:

```bash
npm run db:migrate
```

Run real PostgreSQL + pgvector smoke test:

```bash
npm run verify:db
```

Index the current demo plan:

```bash
npm run index
```

Reset and rebuild the demo index:

```bash
npm run index:reset
```

Search related tasks:

```bash
npm run search -- --query "semantic search" --top-k 5
```

Generate read-only proposal preview:

```bash
npm run propose -- --note "Implemented semantic search. AI proposals are not implemented yet."
```

Start the local web UI:

```bash
npm run web
```

Stop PostgreSQL:

```bash
npm run db:down
```

## Demo Scenario

1. Start PostgreSQL:

```bash
npm run db:up
```

2. Run migrations:

```bash
npm run db:migrate
```

3. Pull Ollama models:

```bash
ollama pull nomic-embed-text-v2-moe
ollama pull qwen3.5:4b
```

4. Index tasks:

```bash
npm run index:reset
```

5. Start the UI:

```bash
npm run web
```

6. Open:

```text
http://localhost:3000
```

7. In AI patch proposal preview, enter:

```text
Implemented semantic search. AI proposals are not implemented yet.
```

8. Generate proposal preview.

9. Check expected proposal:

- Complete: `Add semantic search later`
- Keep open: `Add AI proposal flow later`

10. Select the safe change and click `Apply selected changes`.

11. Confirm when prompted.

12. Verify:

- `PROJECT_PLAN.md` changes only after confirmation;
- progress increases;
- `PROJECT_PLAN.md.bak` is created;
- index summary is shown;
- dashboard refreshes.

## Tests

Fast verification:

```bash
npm run verify
```

This runs tests and TypeScript typecheck. It does not require Docker, PostgreSQL, Ollama, OpenAI, or network access.

Database smoke test:

```bash
npm run db:up
npm run db:migrate
npm run verify:db
```

`verify:db` uses fake embeddings, temporary Markdown files, and temporary database rows. It does not require `OPENAI_API_KEY` and does not call external APIs.

## Known Limitations

- One local project only.
- One active `PROJECT_PLAN.md`.
- Equal task weights only.
- `PROJECT_ARCHIVE.md` is not indexed for semantic search.
- Semantic search quality depends on the selected embedding model.
- Local LLM structured output can still vary; runtime validation and one repair retry handle common failures.
- Proposal-created tasks are supported only at section level.
- Nested proposal-created tasks are rejected in the MVP.
- No task deletion, task movement, or existing task text editing through AI apply.
- No GitHub integration.
- No user accounts.
- No cloud deployment.

## Future Improvements

- Multiple projects.
- Better diff view before apply.
- Safer nested task insertion policy.
- Optional archive indexing.
- Accepted proposal history persistence.
- Richer parser warnings in the UI.
- More configurable RAG chunking.
- Editor extension integration.
- GitHub issue or PR integration.

## Documentation Structure

- `AGENTS.md` - instructions for AI agents working in this repository.
- `DEV_NOTES.md` - current phase, decisions, experiments, problems, and next steps.
- `PROMPT_LOG.md` - journal of important prompts and results.
- `docs/PRODUCT_SPEC.md` - product requirements and MVP definition.
- `docs/ARCHITECTURE.md` - system components and data flow.
- `docs/DATA_MODEL.md` - preliminary entities and fields.
- `docs/RAG_PIPELINE.md` - indexing, retrieval, AI context, and source display.
- `docs/IMPLEMENTATION_PLAN.md` - phased build plan.
