# Living Project Plan

Living Project Plan is a local AI tool for developers that keeps a Markdown project plan accurate while work is happening.

## Problem

Developers often maintain project plans in Markdown, but these plans become outdated quickly. When work is done with an AI coding agent, completed tasks, new follow-up tasks, and changed priorities may not be reflected in the plan.

## Solution Idea

The tool reads `PROJECT_PLAN.md`, builds a task tree from Markdown checkbox lists, calculates progress, finds related plan items using embeddings and RAG, and asks AI to propose plan updates based on a short work note. The user reviews the proposal before any file is changed.

## Status

Phase 6B in progress: local parser, progress calculation, archive logic, local web UI, PostgreSQL + pgvector indexing, semantic task search, read-only AI proposal previews, and safe application of selected proposal changes after explicit confirmation are implemented.

## Local Commands

Install dependencies:

```bash
npm install
```

Run checks:

```bash
npm run verify
```

`npm run verify` is the fast check suite. It runs unit/integration tests and TypeScript typecheck without Docker, PostgreSQL, OpenAI, or network calls.

Run the local web UI:

```bash
npm run web
```

Open `http://localhost:3000`.

## Database And Indexing

Start local PostgreSQL with pgvector:

```bash
npm run db:up
```

The project PostgreSQL container is published on host port `5433` to avoid conflicts with a local PostgreSQL server on `5432`. Inside Docker it still uses the standard PostgreSQL port `5432`.

Run migrations:

```bash
npm run db:migrate
```

Run the real PostgreSQL + pgvector smoke test:

```bash
npm run verify:db
```

Index task chunks from `data/workspace/PROJECT_PLAN.md`:

```bash
npm run index
```

Reset and rebuild task chunks for the demo project:

```bash
npm run index:reset
```

Search related indexed tasks:

```bash
npm run search -- --query "semantic search" --top-k 5
```

Generate a read-only AI patch proposal preview:

```bash
npm run propose -- --note "Implemented semantic search. AI proposals are preview-only."
```

Stop the database:

```bash
npm run db:down
```

For local development and tests, `EMBEDDING_PROVIDER=fake` is used by automated checks. The local manual semantic-search configuration now targets Ollama with `nomic-embed-text-v2-moe` and `EMBEDDING_DIMENSIONS=768`. To use OpenAI embeddings instead, set `EMBEDDING_PROVIDER=openai`, `OPENAI_API_KEY`, and a compatible dimensions value.

`npm run verify:db` is separate from `npm run verify`. It requires a running local PostgreSQL database with migrations applied and checks the real database integration:

```bash
npm run db:up
npm run db:migrate
npm run verify:db
npm run index:reset
npm run search -- --query "semantic search" --top-k 5
npm run web
```

`verify:db` uses the fake embedding provider, does not require `OPENAI_API_KEY`, does not call the OpenAI API, creates temporary Markdown files, and removes its temporary database rows after the smoke test.

Semantic search is read-only. It uses the configured embedding provider to embed the query, searches existing task chunks in pgvector, and returns source metadata. It does not update `PROJECT_PLAN.md` and does not auto-index.

AI patch proposal preview sends the work note plus retrieved task chunks to the configured local LLM provider and displays a structured proposal. Applying a proposal is a separate explicit user action in the local UI. The application service supports only changing selected existing open checkboxes from `[ ]` to `[x]` and adding selected new open tasks at an existing section level. It does not delete tasks, edit existing task text, move tasks, change headings, write `PROJECT_ARCHIVE.md`, or apply anything automatically.

## Real Semantic Search Check

Fake embeddings are deterministic and useful for testing mechanics, but their semantic quality is not meaningful. To manually check real semantic retrieval:

1. Add `OPENAI_API_KEY` to local `.env`.
2. Set `EMBEDDING_PROVIDER=openai`.
3. Set `EMBEDDING_MODEL=text-embedding-3-small`.
4. Set `EMBEDDING_DIMENSIONS=256` if you want the smaller OpenAI local-check profile.
5. Run `npm run db:migrate`.
6. Run `npm run index:reset`.
7. Run `npm run search -- --query "semantic search" --top-k 5`.
8. Set `EMBEDDING_PROVIDER=fake` again after the manual check if you want offline local behavior.

Do not paste API keys into chat. The app only uses the OpenAI embeddings endpoint in this mode; it does not call chat completion APIs.

## Local Semantic Search With Ollama

Ollama lets you check real semantic retrieval locally without `OPENAI_API_KEY`.

1. Install Ollama.
2. Pull the embedding model:

```bash
ollama pull nomic-embed-text-v2-moe
```

3. Check that the model is available:

```bash
ollama list
```

4. Set local `.env`:

```bash
EMBEDDING_PROVIDER=ollama
EMBEDDING_MODEL=nomic-embed-text-v2-moe
EMBEDDING_DIMENSIONS=768
OLLAMA_BASE_URL=http://localhost:11434
```

5. Rebuild the demo index and search:

```bash
npm run db:migrate
npm run index:reset
npm run search -- --query "semantic search" --top-k 5
```

6. Return to offline test mode when needed:

```bash
EMBEDDING_PROVIDER=fake
```

The Ollama provider uses only `POST /api/embed`. It does not use a local chat model and does not send data to external services. The verified local model `nomic-embed-text-v2-moe` returns 768-dimensional vectors, so PostgreSQL uses `vector(768)`.

## Local AI Proposal Preview With Ollama

Phase 6A uses Ollama chat locally for preview-only proposals.

1. Pull the local chat model:

```bash
ollama pull qwen3.5:4b
```

2. Set local `.env`:

```bash
LLM_PROVIDER=ollama
LLM_MODEL=qwen3.5:4b
LLM_NUM_PREDICT=2048
RETRIEVAL_TOP_K=5
RETRIEVAL_MIN_SIMILARITY=0.30
OLLAMA_BASE_URL=http://localhost:11434
```

3. Make sure the embedding index exists:

```bash
npm run index:reset
```

4. Generate a preview:

```bash
npm run propose -- --note "Implemented semantic search. AI proposals are not implemented yet."
```

The `npm run propose` command remains read-only. The UI stores a generated preview server-side with a short-lived `proposalId`; apply requests reference that stored proposal instead of sending arbitrary AI JSON back to the server. Before writing, the server checks that `PROJECT_PLAN.md` has not changed since preview, creates `PROJECT_PLAN.md.bak`, writes atomically through a temporary file and rename, then reindexes the demo project. Retrieved sources are shown from server-side search results even if the model does not explicitly cite them; model-cited sources are displayed separately.

## Documentation Structure

- `AGENTS.md` - instructions for AI agents working in this repository.
- `DEV_NOTES.md` - current phase, decisions, experiments, problems, and next steps.
- `PROMPT_LOG.md` - journal of important prompts and results.
- `docs/PRODUCT_SPEC.md` - product requirements and MVP definition.
- `docs/ARCHITECTURE.md` - system components and data flow.
- `docs/DATA_MODEL.md` - preliminary entities and fields.
- `docs/RAG_PIPELINE.md` - indexing, retrieval, AI context, and source display.
- `docs/IMPLEMENTATION_PLAN.md` - phased build plan.
