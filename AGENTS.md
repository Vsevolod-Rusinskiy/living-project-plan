# AGENTS.md

Instructions for Codex and other AI coding agents working on Living Project Plan.

## Project Context

Living Project Plan is a local AI tool for developers. It keeps a Markdown project plan up to date while the user works with an AI agent in Cursor or Codex.

The project is currently in the planning phase. Do not create application code, install dependencies, or scaffold frameworks unless the user explicitly asks for that phase.

## Working Rules

1. Read this file first.
2. Read the relevant files in `docs/` before making changes.
3. Implement only the phase or task explicitly requested by the user.
4. Do not add features outside the MVP scope.
5. Before changing files, briefly describe the intended plan.
6. After changes, run tests, lint, and typecheck if they are configured.
7. Update `DEV_NOTES.md` with the current work, decisions, problems, and next steps.
8. Do not move to the next implementation phase without an explicit command from the user.

## MVP Boundaries

Allowed for MVP:

- local web application;
- one project;
- one `PROJECT_PLAN.md` file;
- nested Markdown checkbox tasks;
- equal task weights;
- `PROJECT_ARCHIVE.md`;
- manual work note input;
- RAG search over related plan items;
- AI proposal of plan changes;
- user confirmation before writing files;
- display of sources used by RAG.

Out of scope for MVP:

- Cursor or VS Code extension;
- automatic full source code analysis;
- GitHub integration;
- user accounts;
- cloud SaaS;
- multiple projects;
- complex roles and permissions;
- payments;
- automatic file writes without user confirmation;
- weighted tasks;
- production deployment.

