CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  root_path TEXT NOT NULL,
  plan_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS task_chunks (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_file TEXT NOT NULL,
  section_title TEXT NOT NULL,
  task_text TEXT NOT NULL,
  task_path TEXT NOT NULL,
  line_start INTEGER NOT NULL,
  completed BOOLEAN NOT NULL,
  content_hash TEXT NOT NULL,
  embedding_provider TEXT NOT NULL DEFAULT 'fake',
  embedding_model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
  embedding_dimensions INTEGER NOT NULL DEFAULT 256,
  embedding vector(256) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, source_file, line_start)
);

CREATE INDEX IF NOT EXISTS task_chunks_project_id_idx ON task_chunks(project_id);
CREATE INDEX IF NOT EXISTS task_chunks_content_hash_idx ON task_chunks(content_hash);
CREATE INDEX IF NOT EXISTS task_chunks_embedding_idx ON task_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
