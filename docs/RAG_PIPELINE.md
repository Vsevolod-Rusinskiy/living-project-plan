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

For MVP, the most important source is the active task tree from `PROJECT_PLAN.md`.

## Chunking Strategy

### Task Node Chunks

One task node can be a separate chunk.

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

For parent tasks with several children, the app may create a chunk containing the parent and direct subtasks.

Purpose:

- preserve context;
- help AI understand where new subtasks should be inserted;
- avoid retrieving only a tiny child task without its parent phase.

### Section Chunks

Markdown sections can become chunks when they contain text around the task list.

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
3. Convert task nodes and selected subtrees into chunk text.
4. Compute a content hash for each chunk.
5. Create embeddings for new or changed chunks.
6. Store embeddings with chunk metadata.
7. Remove or mark stale chunks when tasks disappear or move.

The MVP can regenerate the whole index after each confirmed plan update if the plan is small.

## Query Flow

1. User enters a work note.
2. The app embeds the work note.
3. The app performs vector search against indexed chunks.
4. The app retrieves top-k relevant chunks.
5. The app applies a minimum relevance threshold.
6. The app displays sources to the user.
7. The app sends the work note and selected chunks to AI.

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

