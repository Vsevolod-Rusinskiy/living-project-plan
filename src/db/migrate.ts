import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { loadConfig } from "../config.js";

const config = loadConfig();
const client = new pg.Client({ connectionString: config.databaseUrl });

try {
  await client.connect();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Could not connect to PostgreSQL. Is it running? Run npm run db:up first. ${message}`);
  process.exit(1);
}

try {
  const migrationDir = join("db", "migrations");
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );

  const appliedResult = await client.query<{ filename: string }>("SELECT filename FROM schema_migrations");
  const applied = new Set(appliedResult.rows.map((row) => row.filename));
  const migrationFiles = (await readdir(migrationDir))
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    if (applied.has(file)) {
      console.log(`Skipped migration: ${file}`);
      continue;
    }

    const migration = await readFile(join(migrationDir, file), "utf8");
    await client.query(migration);
    await client.query(
      `INSERT INTO schema_migrations (filename)
       VALUES ($1)
       ON CONFLICT (filename) DO NOTHING`,
      [file]
    );
    console.log(`Applied migration: ${file}`);
  }

  console.log("Database migration complete");
} finally {
  await client.end();
}
