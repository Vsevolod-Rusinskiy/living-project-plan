-- Local MVP migration: existing task chunk embeddings may have been indexed at 1536 dimensions.
-- They cannot be safely converted to 256-dimensional vectors, so indexed chunks are cleared only
-- when the column is not already vector(256). Project records and Markdown files are preserved.
DO $$
DECLARE
  current_type TEXT;
BEGIN
  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO current_type
  FROM pg_attribute attribute
  JOIN pg_class class ON class.oid = attribute.attrelid
  JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
  WHERE namespace.nspname = 'public'
    AND class.relname = 'task_chunks'
    AND attribute.attname = 'embedding'
    AND NOT attribute.attisdropped;

  IF current_type IS DISTINCT FROM 'vector(256)' THEN
    DELETE FROM task_chunks;
    DROP INDEX IF EXISTS task_chunks_embedding_idx;

    ALTER TABLE task_chunks
      ALTER COLUMN embedding TYPE vector(256);

    CREATE INDEX IF NOT EXISTS task_chunks_embedding_idx
      ON task_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
  END IF;
END $$;

ALTER TABLE task_chunks
  ADD COLUMN IF NOT EXISTS embedding_provider TEXT NOT NULL DEFAULT 'fake',
  ADD COLUMN IF NOT EXISTS embedding_model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
  ADD COLUMN IF NOT EXISTS embedding_dimensions INTEGER NOT NULL DEFAULT 256;
