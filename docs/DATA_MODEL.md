# Data Model

This document describes the preliminary data model for Living Project Plan. The model may start as in-memory structures and local files, then evolve into a small local database when embeddings and semantic search are added.

## MVP Entity Status

Definitely needed in MVP:

- `documents`;
- `task_nodes`;
- `chunks`;
- `work_notes`;
- `ai_patch_proposals`.

Can be minimal or deferred:

- `projects` can be hardcoded or represented by local configuration in MVP because there is only one project.

## projects

Represents a local project tracked by Living Project Plan.

MVP status: required in Phase 4 for grouping indexed task chunks.

Main fields:

- `id` - stable project identifier.
- `name` - display name.
- `root_path` - local filesystem path to the project.
- `plan_path` - path to `PROJECT_PLAN.md`.
- `archive_path` - path to `PROJECT_ARCHIVE.md`.
- `created_at` - creation timestamp.
- `updated_at` - last update timestamp.

Purpose:

- allows future support for multiple projects;
- stores where project documents live;
- gives other entities a project-level owner.

MVP note:

For Phase 4, the application stores one deterministic local project row. Multiple projects are still out of scope.

## documents

Represents Markdown files managed or indexed by the app.

MVP status: Phase 6A implements preview in memory only. Persistence can be deferred until proposals can be accepted or rejected.

Main fields:

- `id` - stable document identifier.
- `project_id` - owning project ID.
- `type` - document type, such as `plan` or `archive`.
- `path` - local path to the file.
- `content_hash` - hash of the current file content.
- `last_indexed_at` - timestamp of the last embedding/index update.
- `created_at` - creation timestamp.
- `updated_at` - last update timestamp.

Purpose:

- tracks `PROJECT_PLAN.md` and `PROJECT_ARCHIVE.md`;
- detects when re-parsing or re-indexing is needed;
- connects chunks and task nodes to source files.

## task_nodes

Represents a task or subtask parsed from a Markdown checkbox list.

MVP status: required.

Main fields:

- `id` - stable internal task ID.
- `document_id` - source document ID.
- `parent_id` - parent task ID, or null for root-level tasks.
- `title` - task text without checkbox syntax.
- `status` - `open` or `completed`.
- `depth` - nesting level.
- `order_index` - position among sibling tasks.
- `line_start` - starting line in the Markdown source.
- `line_end` - ending line in the Markdown source.
- `raw_markdown` - original Markdown text for this task block when needed.
- `progress_percent` - calculated completion percentage.
- `created_at` - first seen timestamp if tracked.
- `completed_at` - completion timestamp if known.
- `updated_at` - last update timestamp.

Purpose:

- stores the task tree;
- supports progress calculation;
- provides source references for RAG;
- gives AI proposals stable IDs to reference.

MVP note:

`completed_at` may not be available from Markdown alone. It can be inferred only when the app observes a change or when archive metadata is introduced.

## chunks

Represents searchable text units used for embeddings and RAG.

MVP status: implemented in Phase 4 as `task_chunks`.

Main fields:

- `id` - stable chunk identifier.
- `project_id` - owning project ID.
- `document_id` - source document ID.
- `task_node_id` - linked task node ID, if the chunk comes from a task.
- `source_file` - source Markdown filename.
- `section_title` - source section title.
- `task_text` - task title without checkbox syntax.
- `task_path` - section and parent-task path.
- `line_start` - source line in `PROJECT_PLAN.md`.
- `completed` - task completion status.
- `text` - chunk text sent to the embedding model.
- `embedding` - vector representation.
- `embedding_provider` - provider that created the vector, for example `fake` or `openai`.
- `embedding_model` - model that created the vector, for example `text-embedding-3-small`.
- `embedding_dimensions` - vector size; local Ollama MVP profile uses `768`.
- `content_hash` - hash used to detect stale embeddings.
- `created_at` - creation timestamp.
- `updated_at` - last update timestamp.

Purpose:

- powers semantic search;
- connects retrieved context back to source tasks;
- allows source display in the UI.

MVP note:

Phase 4 uses the simplest MVP rule: one task node equals one chunk. Phase 5.5 stores provider/model/dimension metadata so search can reject mismatched embedding settings. Empty sections are not indexed. `PROJECT_ARCHIVE.md` is not indexed yet.

## work_notes

Represents short user notes about completed or changed work.

MVP status: required.

Main fields:

- `id` - stable note identifier.
- `project_id` - owning project ID.
- `text` - user-entered work note.
- `created_at` - timestamp when the note was submitted.
- `embedding` - optional vector representation of the note.
- `related_chunk_ids` - chunks retrieved for this note.
- `ai_patch_proposal_id` - proposal generated from the note, if any.

Purpose:

- records what the user said changed;
- acts as the query for semantic search;
- connects user intent to AI proposals.

MVP note:

Persisting all work notes can be deferred if needed, but the app should at least keep the current note during proposal generation.

## ai_patch_proposals

Represents a structured AI suggestion for updating the plan.

MVP status: required.

Main fields:

- `id` - stable proposal identifier.
- `project_id` - owning project ID.
- `work_note_id` - source work note ID.
- `status` - `preview`, `draft`, `accepted`, `rejected`, or `applied`.
- `raw_ai_response` - original AI response for debugging.
- `validated_json` - parsed and validated proposal.
- `sources` - retrieved chunks used to create the proposal.
- `created_at` - creation timestamp.
- `confirmed_at` - timestamp of user confirmation, if accepted.
- `applied_at` - timestamp when file changes were written.

Expected proposal content:

- `summary` - short explanation of the preview.
- `completeTaskIds` - retrieved chunk IDs AI suggests marking completed later.
- `keepOpenTaskIds` - retrieved chunk IDs AI says should remain open.
- `createTasks` - new task suggestions with section, optional parent, text, and reason.
- `confidence` - `low`, `medium`, or `high`.
- `warnings` - safety or evidence warnings.
- `sourceChunkIds` - retrieved chunk IDs used as evidence.

Purpose:

- keeps AI output separate from deterministic file writes;
- supports review and confirmation;
- provides an audit trail for plan changes.

Phase 6B note:

For the local MVP, `ai_patch_proposals` are stored in an in-memory server-side proposal store rather than a database table. The stored record includes a generated `proposalId`, `createdAt`, `expiresAt`, work note, validated proposal JSON, retrieved sources, model-referenced sources, and a hash of `PROJECT_PLAN.md` at preview time. Apply uses this stored record and never accepts arbitrary proposal JSON from the client.

## Relationships

```text
projects
  |
  +--> documents
  |       |
  |       +--> task_nodes
  |       |
  |       +--> chunks
  |
  +--> work_notes
          |
          +--> ai_patch_proposals
                    |
                    +--> chunks as sources
```

## MVP Storage Approach

The MVP can start with:

- Markdown files as source of truth;
- in-memory parsed task tree;
- local JSON or SQLite for embeddings and proposal history when needed.

The safest rule is that `PROJECT_PLAN.md` remains the human-readable source of truth. Any database or index can be rebuilt from Markdown if needed.
