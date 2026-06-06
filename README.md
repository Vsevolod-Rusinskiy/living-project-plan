# Living Project Plan

Living Project Plan is a local AI tool for developers that keeps a Markdown project plan accurate while work is happening.

## Problem

Developers often maintain project plans in Markdown, but these plans become outdated quickly. When work is done with an AI coding agent, completed tasks, new follow-up tasks, and changed priorities may not be reflected in the plan.

## Solution Idea

The tool reads `PROJECT_PLAN.md`, builds a task tree from Markdown checkbox lists, calculates progress, finds related plan items using embeddings and RAG, and asks AI to propose plan updates based on a short work note. The user reviews the proposal before any file is changed.

## Status

Planning phase.

## Documentation Structure

- `AGENTS.md` - instructions for AI agents working in this repository.
- `DEV_NOTES.md` - current phase, decisions, experiments, problems, and next steps.
- `PROMPT_LOG.md` - journal of important prompts and results.
- `docs/PRODUCT_SPEC.md` - product requirements and MVP definition.
- `docs/ARCHITECTURE.md` - system components and data flow.
- `docs/DATA_MODEL.md` - preliminary entities and fields.
- `docs/RAG_PIPELINE.md` - indexing, retrieval, AI context, and source display.
- `docs/IMPLEMENTATION_PLAN.md` - phased build plan.

