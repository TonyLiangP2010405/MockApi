import Database from "better-sqlite3";
import * as path from "path";

// Single-file SQLite database, created automatically on first run.
// No database server needed — it's just a file next to the project.
const db = new Database(path.join(__dirname, "..", "wyrestorm.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )
`);

export function getValue(key: string): string | undefined {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

export function setValue(key: string, value: string): void {
  db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, value);
}
