import pg from "pg";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

pg.types.setTypeParser(1700, Number);
export function createPool(connectionString) {
  if (!connectionString)
    throw new Error(
      "DATABASE_URL is required. Run npm run offline:setup first.",
    );
  const url = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    throw new Error(
      "Offline mode requires PostgreSQL on this computer (loopback only).",
    );
  return new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  });
}
export async function transaction(pool, work, { readOnly = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query(
      readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN",
    );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function migrate(pool) {
  const sql = await readFile(
    new URL("../database/local/001_initial.sql", import.meta.url),
    "utf8",
  );
  const digest = createHash("sha256").update(sql).digest("hex");
  await transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(71603118)");
    await db.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await db.query(
      "SELECT digest FROM schema_migrations WHERE version='001_initial'",
    );
    if (rows.length && rows[0].digest !== digest)
      throw new Error(
        "Migration checksum differs. Preserve the database and review the schema before starting.",
      );
    if (!rows.length) {
      await db.query(sql);
      await db.query(
        "INSERT INTO schema_migrations(version,digest) VALUES('001_initial',$1)",
        [digest],
      );
    }
  });
}
