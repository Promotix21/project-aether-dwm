// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Aether state lives in its own synchronous SQLite file.
import * as NodeCrypto from "node:crypto";
import * as NodeSqlite from "node:sqlite";

/**
 * Aether keeps its project intelligence in `aether.sqlite`, apart from the upstream
 * `statev2.sqlite`, so upstream migrations never collide with Aether tables. Schema
 * changes bump `SCHEMA_VERSION` and add a step to `migrate`.
 */
const SCHEMA_VERSION = 1;

export type AetherDb = NodeSqlite.DatabaseSync;

export const openAetherDb = (path: string): AetherDb => {
  const db = new NodeSqlite.DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
};

const migrate = (db: AetherDb) => {
  const current = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
  );
  if (current >= SCHEMA_VERSION) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      project_id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      profile_json TEXT,
      onboarded_at TEXT,
      fallback_json TEXT,
      graph_built_at TEXT,
      repo_edges_json TEXT,
      history_indexed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      verification TEXT NOT NULL,
      status TEXT NOT NULL,
      superseded_by TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      originator TEXT NOT NULL,
      related_json TEXT NOT NULL DEFAULT '[]',
      fingerprint TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS memories_fingerprint ON memories (project_id, fingerprint)
      WHERE fingerprint IS NOT NULL;
    CREATE INDEX IF NOT EXISTS memories_project ON memories (project_id, status, category);
    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      id UNINDEXED, project_id UNINDEXED, title, content, tokenize = 'porter unicode61'
    );
    CREATE TABLE IF NOT EXISTS history_sessions (
      key TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      session_id TEXT NOT NULL,
      title TEXT NOT NULL,
      cwd TEXT NOT NULL,
      started_at TEXT,
      updated_at TEXT,
      message_count INTEGER NOT NULL,
      summary_only INTEGER NOT NULL,
      files_json TEXT NOT NULL,
      source_path TEXT NOT NULL,
      source_stamp TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_project ON history_sessions (project_id, updated_at);
    CREATE TABLE IF NOT EXISTS history_messages (
      session_key TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      at TEXT,
      PRIMARY KEY (session_key, ordinal)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(
      session_key UNINDEXED, project_id UNINDEXED, title, body, tokenize = 'porter unicode61'
    );
    CREATE TABLE IF NOT EXISTS graph_nodes (
      project_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, detail TEXT,
      PRIMARY KEY (project_id, id)
    );
    CREATE TABLE IF NOT EXISTS graph_edges (
      project_id TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL, evidence TEXT NOT NULL,
      PRIMARY KEY (project_id, src, dst, kind)
    );
    CREATE TABLE IF NOT EXISTS skill_state (
      project_id TEXT NOT NULL, skill_id TEXT NOT NULL, trust TEXT, enabled INTEGER, auto_activate INTEGER,
      PRIMARY KEY (project_id, skill_id)
    );
    CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      control_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      severity TEXT NOT NULL,
      confidence TEXT NOT NULL,
      component TEXT,
      file TEXT,
      line INTEGER,
      source TEXT NOT NULL,
      evidence TEXT NOT NULL,
      remediation TEXT NOT NULL,
      status TEXT NOT NULL,
      revision TEXT,
      note TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      UNIQUE (project_id, fingerprint)
    );
    CREATE TABLE IF NOT EXISTS scan_runs (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, scanner TEXT NOT NULL, status TEXT NOT NULL,
      revision TEXT, findings INTEGER NOT NULL, message TEXT NOT NULL,
      started_at TEXT NOT NULL, finished_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS scan_runs_project ON scan_runs (project_id, finished_at);
    CREATE TABLE IF NOT EXISTS deliveries (
      project_id TEXT NOT NULL, at TEXT NOT NULL, task TEXT NOT NULL, memories_json TEXT NOT NULL,
      skills_json TEXT NOT NULL, chars INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS deliveries_project ON deliveries (project_id, at);
    CREATE TABLE IF NOT EXISTS control_state (
      project_id TEXT NOT NULL, control_id TEXT NOT NULL, status TEXT NOT NULL, note TEXT,
      revision TEXT, updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, control_id)
    );
  `);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
};

export const newId = (prefix: string) =>
  `${prefix}_${NodeCrypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;

export const hash = (...parts: ReadonlyArray<string>) =>
  NodeCrypto.createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 32);

export const nowIso = () => new Date().toISOString();

/** Turns free text into an FTS5 query of quoted prefix terms, so user input is never FTS syntax. */
// Words that match nearly every record once prefix-expanded; they carry no retrieval signal.
export const FTS_STOPWORD_SET: ReadonlySet<string> = new Set(
  "a an and are as at be but by can cant do does for from had has have how i if in into is it its me my no not of on or our so that the their them then there these they this to up us was we were what when where which who why will with would you your am im ive dont wont just now also than too very".split(
    " ",
  ),
);

export const ftsQuery = (text: string): string | null => {
  const terms = (text.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? [])
    .filter((term) => !FTS_STOPWORD_SET.has(term))
    .slice(0, 24);
  if (terms.length === 0) return null;
  // Short terms match whole words only; a two-letter prefix would match half the vocabulary.
  return Array.from(new Set(terms))
    .map((term) => (term.length < 4 ? `"${term}"` : `"${term}"*`))
    .join(" OR ");
};

export const transaction = <A>(db: AetherDb, body: () => A): A => {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = body();
    db.exec("COMMIT");
    return result;
  } catch (cause) {
    db.exec("ROLLBACK");
    throw cause;
  }
};
