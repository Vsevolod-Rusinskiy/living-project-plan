-- Local MVP migration for Ollama nomic-embed-text-v2-moe.
-- Existing indexed chunks may be 256-dimensional and cannot be safely converted to 768.
-- Only indexed chunks are cleared. Project records and Markdown files are preserved.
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

  IF current_type IS DISTINCT FROM 'vector(768)' THEN
    DELETE FROM task_chunks;
    DROP INDEX IF EXISTS task_chunks_embedding_idx;

    ALTER TABLE task_chunks
      ALTER COLUMN embedding TYPE vector(768);

    CREATE INDEX IF NOT EXISTS task_chunks_embedding_idx
      ON task_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
  END IF;
END $$;

ALTER TABLE task_chunks
  ALTER COLUMN embedding_dimensions SET DEFAULT 768,
  ALTER COLUMN embedding_model SET DEFAULT 'nomic-embed-text-v2-moe';
