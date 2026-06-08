# RAG Pipeline

The RAG pipeline helps Living Project Plan send only relevant plan context to AI. It should improve AI suggestions without giving the model the entire project history by default.

## Goals

- Find tasks related to a short user work note.
- Give AI enough context to propose accurate plan changes.
- Show the user which sources influenced the proposal.
- Avoid sending unrelated project documentation.
- Handle weak or missing retrieval results safely.

## Indexed Data

The MVP should index:

- current tasks from `PROJECT_PLAN.md`;
- parent task context for nested tasks;
- nearby subtasks when useful;
- selected metadata such as status, depth, source file, and line numbers.

Optional later indexes:

- `PROJECT_ARCHIVE.md`;
- `DEV_NOTES.md`;
- implementation notes;
- previous work notes;
- accepted AI patch proposals.

For Phase 4 and Phase 5, only the active task tree from `PROJECT_PLAN.md` is indexed. `PROJECT_ARCHIVE.md` is not indexed yet.

## Chunking Strategy

### Task Node Chunks

In Phase 4, one task node is one chunk.

Example chunk text:

```text
Task: Implement Markdown parser
Status: open
Parent: Phase 1 - Markdown parser and progress calculation
Children:
- Parse nested checkbox list
- Preserve source line numbers
Source: PROJECT_PLAN.md:12
```

This works well because user notes often refer to specific completed work.

### Subtree Chunks

Deferred. For parent tasks with several children, a future phase may create a chunk containing the parent and direct subtasks.

Purpose:

- preserve context;
- help AI understand where new subtasks should be inserted;
- avoid retrieving only a tiny child task without its parent phase.

### Section Chunks

Deferred. Markdown sections may become chunks later when they contain text around the task list.

Purpose:

- keep phase descriptions or planning notes available;
- support future documentation retrieval.

## Chunk Metadata

Each chunk should store:

- `chunk_id`;
- `document_id`;
- `task_node_id`, if applicable;
- `chunk_type`;
- source file path;
- line range;
- task title;
- task status;
- parent task title;
- depth;
- content hash;
- embedding model name or version.

Metadata is required for displaying sources and detecting stale embeddings.

## Embedding Creation

1. Parse `PROJECT_PLAN.md`.
2. Build or update task nodes.
3. Convert each task node into one chunk.
4. Compute a content hash for each chunk.
5. Create embeddings for new or changed chunks.
6. Store embeddings with chunk metadata.
7. Remove stale chunks when tasks disappear or move.

Phase 4 stores chunks in PostgreSQL with pgvector. Phase 5 retrieves related chunks from that index. Phase 5.5 supports switching between fake embeddings for deterministic offline checks, OpenAI embeddings for hosted manual semantic quality checks, and Ollama embeddings for local manual semantic quality checks. The verified local Ollama profile uses `nomic-embed-text-v2-moe` with `EMBEDDING_DIMENSIONS=768`.

## Phase 5 Boundary

Phase 5 implements read-only semantic retrieval over existing indexed task chunks. It does not auto-index before search, does not modify Markdown files, does not close tasks, and does not call chat completion APIs. AI patch proposals and RAG answer generation belong to Phase 6 or later.

Phase 5.5 keeps the same boundary. It only adds provider/model/dimension configuration, schema support for `vector(768)`, and a safe `npm run index:reset` command for rebuilding demo task chunks when embedding settings change.

The Ollama provider calls only the local `POST /api/embed` endpoint configured by `OLLAMA_BASE_URL`. It does not use API keys, chat completion APIs, or external services.

## Phase 6A Preview Boundary

Phase 6A adds read-only AI patch proposal preview. It sends only the user work note and retrieved task chunks to a proposal LLM provider.

Phase 6A does not:

- apply proposals to `PROJECT_PLAN.md`;
- update `PROJECT_ARCHIVE.md`;
- create backups;
- add an Apply button;
- start automatic task closure.

The local Ollama proposal provider calls only `POST /api/chat` with `stream: false`, `think: false`, a structured JSON schema, and `options.num_predict` from `LLM_NUM_PREDICT`. It sends a compact context containing the work note plus retrieved task id, task text, section title, and similarity. Automated tests use a fake LLM provider and do not require Ollama.

If Ollama returns empty, incomplete, or invalid JSON, the provider makes one repair retry with the same retrieved context and the specific validation error. If the retry still fails, the command reports safe diagnostics about the response length, truncation reason, model, HTTP status, and short content excerpts without logging the full prompt.

Phase 6A.1 calibrates proposal quality after runtime validation without weakening safety:

- explicit completion notes can mark only matching retrieved tasks complete;
- explicit pending notes keep matching retrieved tasks open;
- vague notes keep retrieved tasks open and should include a low-evidence warning;
- neighboring tasks are not closed only because they are semantically similar;
- retrieved sources are displayed from server-side search results even when the model returns an empty `sourceChunkIds` array;
- `sourceChunkIds` is treated as model evidence and displayed separately from retrieved sources.

## Phase 6B Apply Boundary

Phase 6B applies only user-selected, validated proposal operations after explicit confirmation.

Allowed operations:

- mark an existing open checkbox task as completed by changing only `[ ]` to `[x]`;
- add a new open checkbox task at an existing section level.

Not allowed:

- deleting tasks;
- editing existing task text;
- moving tasks;
- changing headings;
- writing `PROJECT_ARCHIVE.md`;
- automatic apply;
- accepting arbitrary proposal JSON from the client.

The server stores each preview in memory with a generated `proposalId`, a 15-minute TTL, retrieved source metadata, the validated proposal, and a hash of the current `PROJECT_PLAN.md`. Apply requests reference the stored `proposalId` and selected operation ids/indexes. If the proposal expired, was already applied, references unknown ids, or `PROJECT_PLAN.md` changed after preview, apply is rejected without backup or file writes.

For the MVP, proposal-created tasks are supported only when `parentTaskId` is `null` and `sectionTitle` matches exactly one existing section. Nested task creation is rejected until a safer insertion policy is implemented.

## Query Flow

1. User enters a work note.
2. The app embeds the work note.
3. The app performs vector search against indexed chunks.
4. The app retrieves top-k relevant chunks.
5. The app applies a minimum relevance threshold.
6. The app displays sources to the user.
7. In Phase 5, the app stops here and displays the related task sources.
8. In a later phase, the app may send the work note and selected chunks to AI.

Example:

```text
Work note:
"Finished nested Markdown parser and progress calculation."

Retrieved chunks:
1. Phase 1 - Markdown parser and progress calculation
2. Parse nested checkbox tasks
3. Calculate equal-weight progress
```

## Top-K Retrieval

Initial MVP values:

- retrieve `top_k = 5` chunks;
- include parent context for each selected task;
- optionally include direct children for selected parent tasks.

The exact values can be adjusted during implementation.

Phase 5 provides:

- CLI search through `npm run search -- --query "semantic search" --top-k 5`;
- API search through `POST /api/search`;
- UI search through the local related task search panel;
- source metadata including task text, section title, task path, source file, line number, status, and similarity score.

The search uses pgvector cosine distance. Results are sorted by descending similarity and may be filtered by `minSimilarity`.

Indexing and search must use the same embedding provider, model, and dimensions. The database stores this metadata per chunk. If the current search settings do not match the indexed chunks, the app should show a clear reindex instruction instead of returning misleading results.

## Context Sent To AI

AI should receive:

- user work note;
- retrieved task chunks;
- source IDs and metadata;
- current task statuses for retrieved chunks;
- concise instruction to return only structured JSON;
- rules that file changes require user confirmation;
- rules that unknown tasks must not be modified.

AI should not receive:

- full source code;
- unrelated project files;
- entire archive by default;
- secrets or environment files;
- instructions to write files directly.

## Expected AI JSON

The AI should return JSON with a shape similar to:

```json
{
  "summary": "Short explanation of the proposed plan update.",
  "close_tasks": [
    {
      "task_id": "task_123",
      "reason": "The work note says this task was completed.",
      "source_ids": ["chunk_1"]
    }
  ],
  "add_tasks": [
    {
      "parent_task_id": "task_456",
      "title": "Add tests for malformed indentation",
      "reason": "The parser work exposed an edge case.",
      "source_ids": ["chunk_2"]
    }
  ],
  "keep_open_tasks": [
    {
      "task_id": "task_789",
      "reason": "The work note does not prove this is complete.",
      "source_ids": ["chunk_3"]
    }
  ],
  "archive_candidates": [
    {
      "task_id": "task_111",
      "reason": "Task is completed and no longer recent.",
      "source_ids": ["chunk_4"]
    }
  ],
  "confidence": "medium",
  "needs_user_clarification": false,
  "clarifying_question": null
}
```

The app must validate this JSON before showing it as a proposal.

Phase 6A validates the preview JSON and rejects unknown retrieved chunk IDs. The preview is displayed to the user but never applied.

## Source Display

For every retrieved chunk, the UI should show:

- task title;
- status;
- source file;
- line number or line range;
- relevance score;
- short excerpt.

For every AI recommendation, the UI should show which source chunks were used.

Example:

```text
Suggested close:
- "Parse nested checkbox tasks"

Sources:
- PROJECT_PLAN.md:18, score 0.86
- PROJECT_PLAN.md:21, score 0.79
```

## Low Relevance Handling

If top results are below the relevance threshold:

- show a warning that related tasks were not confidently found;
- ask the user to add more detail to the work note;
- allow AI proposal only with a low-confidence label;
- prevent automatic task closure from weak evidence;
- prefer suggesting clarification over changing the plan.

Example user-facing message:

```text
No strongly related tasks were found. Add a more specific note or review the proposal carefully.
```

## Insufficient Data Handling

If the app cannot retrieve enough context:

- do not invent task IDs;
- do not close tasks without sources;
- AI may suggest new tasks only under a clearly chosen parent or under an "Unsorted" area if such a rule exists;
- ask a clarifying question when the note cannot be mapped to the plan;
- keep all file writes behind confirmation.

## Proposal Safety Rules

The app should reject or flag AI output when:

- JSON is invalid;
- task IDs do not exist;
- a task title is ambiguous and no task ID is provided;
- AI suggests closing a parent task with open children;
- AI suggests writing to files other than allowed project documents;
- source IDs are missing for important claims;
- confidence is low but destructive changes are suggested.

## Re-Indexing

After a confirmed update:

1. Write `PROJECT_PLAN.md`.
2. Write `PROJECT_ARCHIVE.md` if archive changes are confirmed.
3. Re-read `PROJECT_PLAN.md`.
4. Rebuild the task tree.
5. Recalculate progress.
6. Rebuild or update chunks.
7. Refresh embeddings for changed chunks.
