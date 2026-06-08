# Architecture

Living Project Plan is a local web application that reads a Markdown project plan, builds a task model, calculates progress, uses RAG to find relevant tasks, asks AI for a proposed update, and writes changes only after confirmation.

## High-Level Flow

```text
User
  |
  v
Local Web UI
  |
  +--> Read PROJECT_PLAN.md
  |       |
  |       v
  |   Markdown Parser
  |       |
  |       v
  |   Task Tree
  |       |
  |       +--> Progress Calculator
  |       |
  |       +--> Archive Manager
  |
  +--> Work Note Input
          |
          v
      Embeddings + Vector Search
          |
          v
      Relevant Plan Chunks
          |
          v
      AI Patch Proposal
          |
          v
      User Confirmation
          |
          v
      Update PROJECT_PLAN.md
          |
          v
      Recalculate Progress
```

## Main Components

### File Reader

Reads `PROJECT_PLAN.md` from the local project directory.

Responsibilities:

- check whether the file exists;
- load Markdown text;
- pass raw content to the parser;
- avoid modifying the file during read operations.

### Markdown Parser

Converts Markdown checkbox lists into structured task nodes.

Responsibilities:

- detect checkbox list items;
- detect completed and open states;
- infer nesting from indentation;
- preserve source line numbers;
- preserve surrounding Markdown where possible;
- produce warnings for ambiguous structure.

### Task Tree

In-memory representation of the plan.

Responsibilities:

- store parent-child task relationships;
- preserve task order;
- expose blocks, tasks, subtasks, and leaves;
- provide stable task references for UI, RAG, and patch proposals.

### Progress Calculator

Computes completion percentages.

Responsibilities:

- calculate progress for each task block;
- calculate total project progress;
- use equal task weight in MVP;
- provide values for text display and green square visual indicators.

Example:

```text
Project Progress
[green][green][green][empty][empty] 60%
```

### Archive Manager

Keeps the main plan focused on current work.

Responsibilities:

- detect completed tasks old enough to archive;
- keep active tasks in `PROJECT_PLAN.md`;
- keep several recently completed tasks in `PROJECT_PLAN.md`;
- move older completed tasks to `PROJECT_ARCHIVE.md`;
- avoid archiving tasks with open subtasks;
- preserve enough context to understand archived work later.

### Local Web UI

Displays project state and collects user input.

Responsibilities:

- show task tree;
- show progress by block and for the whole project;
- show green square progress indicators;
- provide a field for a short work note;
- show related sources found by RAG;
- show AI patch proposals;
- require confirmation before file writes.

### Work Note Input

A short text field where the user explains what changed.

Examples:

- "Finished Markdown parser and added tests for nested checkboxes."
- "Implemented archive file creation and moved old completed onboarding tasks."
- "Decided to postpone GitHub integration."

### Embeddings

Vector representations of task nodes and documentation chunks.

Responsibilities:

- turn task text and relevant context into embeddings;
- update embeddings when the plan changes;
- support semantic retrieval for work notes.

Phase 4 and Phase 5 implementation:

- one task node becomes one chunk;
- chunks are stored in PostgreSQL with pgvector;
- the default provider is deterministic `fake`;
- the `openai` provider is available only with explicit environment configuration;
- the `ollama` provider is available only with explicit local environment configuration and calls local `POST /api/embed`;
- the local Ollama MVP profile uses 768-dimensional embeddings;
- indexed chunks store provider, model, and dimensions metadata;
- semantic search retrieves existing chunks in read-only mode.

### Vector Search

Finds relevant plan chunks for a work note.

Responsibilities:

- embed the work note;
- retrieve top-k related task chunks;
- return relevance scores and source metadata;
- handle low-relevance results.

### AI Patch Proposal

Structured AI response describing suggested plan changes.

Responsibilities:

- suggest which tasks to close;
- suggest which tasks to add;
- suggest which tasks should remain open;
- include reasoning;
- reference retrieved sources;
- return machine-readable JSON.

Phase 6A implementation:

- uses a `ProposalLlmProvider` abstraction;
- supports `fake` for automated tests;
- supports local `ollama` via `POST /api/chat`;
- sends only retrieved task chunks and the work note;
- validates structured JSON before display;
- displays preview only and does not write Markdown files.

### User Confirmation

The safety gate before any write.

Responsibilities:

- show proposed changes clearly;
- let the user accept or reject changes;
- optionally allow later editing of proposals;
- block automatic writes.

### Markdown Updater

Applies confirmed changes to `PROJECT_PLAN.md`.

Responsibilities:

- update checkbox states;
- insert new tasks in appropriate locations;
- preserve unrelated Markdown;
- call archive logic when needed;
- write `PROJECT_PLAN.md` and `PROJECT_ARCHIVE.md`;
- trigger progress recalculation after write.

## Deterministic Logic

Deterministic logic should produce predictable results without AI.

Includes:

- file reading;
- Markdown checkbox parsing;
- task tree construction;
- progress calculation;
- green square progress mapping;
- archive eligibility checks;
- Markdown file updates after confirmed changes;
- validation of AI proposal JSON;
- source line and task ID tracking.

Deterministic logic should be heavily tested because it protects the user's project files.

## RAG Logic

RAG logic retrieves relevant context before asking AI.

Includes:

- chunk creation from task nodes and documentation;
- embedding generation;
- vector index storage;
- top-k vector search;
- relevance threshold handling;
- source metadata returned to UI;
- context assembly for AI.

RAG logic should keep the AI context small and focused. It should not send the entire project plan unless the plan is small enough and the user accepts that behavior.

Current Phase 6B boundary: indexing, retrieval/top-k search, read-only AI proposal preview, and safe selected apply exist. Search and preview do not auto-index and do not modify Markdown files. Provider/model/dimension mismatches require reindexing. Ollama proposal preview uses compact retrieved context, schema-bound JSON output, `think: false`, `stream: false`, configured `LLM_NUM_PREDICT`, and one repair retry for empty or incomplete JSON. Phase 6A.1 adds conservative deterministic calibration for explicit completed/pending evidence and displays retrieved sources separately from model-referenced sources. Phase 6B applies only selected complete/create operations after explicit confirmation through a deterministic application service.

## AI Logic

AI logic proposes changes but does not apply them directly.

Includes:

- prompt construction;
- structured JSON response request;
- proposal validation;
- reasoning display;
- mapping AI suggestions back to known task IDs;
- rejection of proposals that reference unknown or ambiguous tasks.

AI output is advisory. The app writes files only after deterministic validation and explicit user confirmation.

Phase 6B separates AI output from file writes:

- AI produces only a validated proposal preview;
- the server stores the preview with a generated `proposalId`, TTL, source metadata, and plan hash;
- the client can apply only selected ids/indexes from that stored preview;
- deterministic apply code validates current file state before writing;
- `PROJECT_PLAN.md` is backed up and written atomically;
- `PROJECT_ARCHIVE.md` is not touched by proposal apply;
- the index is rebuilt after a successful Markdown update.

## Write Flow

```text
AI Proposal JSON
  |
  v
Validate Proposal
  |
  v
Show Diff / Change List
  |
  v
User Confirms?
  |
  +--> No: discard proposal
  |
  +--> Yes
        |
        v
    Apply Selected Markdown Changes
        |
        v
    Write PROJECT_PLAN.md
        |
        v
    Reindex + Re-read + Recalculate
```

## MVP Deployment Shape

The MVP runs locally. It does not require production deployment, login, payments, or cloud hosting.
