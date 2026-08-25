/**
 * Persistence — node:sqlite (DatabaseSync), zero native deps.
 * Tables are created idempotently; WAL mode for concurrent readers.
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.SENTINEL_DATA_DIR ?? join(here, "../../data");
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, "sentinel.sqlite"));
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  alert_json TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_incidents_open_fp
  ON incidents(fingerprint) WHERE status IN ('investigating','awaiting_approval','remediating');

CREATE TABLE IF NOT EXISTS agent_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  idx INTEGER NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  tool_name TEXT,
  tool_args_json TEXT,
  duration_ms INTEGER,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  proposal_id TEXT NOT NULL,
  status TEXT NOT NULL,
  mode TEXT NOT NULL,
  safety_json TEXT NOT NULL,
  lines_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT,
  finished_at TEXT,
  approved_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT NOT NULL,
  details_json TEXT
);

CREATE TABLE IF NOT EXISTS rag_chunks (
  id TEXT PRIMARY KEY,
  doc_path TEXT NOT NULL,
  doc_title TEXT NOT NULL,
  heading TEXT NOT NULL,
  text TEXT NOT NULL,
  terms_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc ON rag_chunks(doc_path);
`);

export function audit(actor: string, action: string, subject: string, details?: unknown): void {
  db.prepare(
    "INSERT INTO audit_log (ts, actor, action, subject, details_json) VALUES (?,?,?,?,?)",
  ).run(new Date().toISOString(), actor, action, subject, details ? JSON.stringify(details) : null);
}
