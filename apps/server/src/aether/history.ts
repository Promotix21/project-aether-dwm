// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Read-only parsing of provider transcript stores.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import type {
  AetherHistoryIndexResult,
  AetherHistoryMessage,
  AetherHistoryProvider,
  AetherHistorySearchInput,
  AetherHistorySession,
} from "@t3tools/contracts";

import { redact } from "./redact.ts";
import { type AetherDb, ftsQuery, nowIso, transaction } from "./store.ts";

const MAX_MESSAGES = 600;
const MAX_MESSAGE_CHARS = 8_000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;

export interface ParsedSession {
  readonly provider: AetherHistoryProvider;
  readonly sessionId: string;
  readonly title: string;
  readonly cwd: string;
  readonly startedAt: string | null;
  readonly updatedAt: string | null;
  readonly messages: ReadonlyArray<AetherHistoryMessage>;
  readonly summaryOnly: boolean;
  readonly messageCount: number;
  readonly files: ReadonlyArray<string>;
  readonly sourcePath: string;
  readonly sourceStamp: string;
}

export interface HistoryLocations {
  readonly claude: ReadonlyArray<string>;
  readonly codex: ReadonlyArray<string>;
  readonly opencode: ReadonlyArray<string>;
  readonly antigravity: ReadonlyArray<string>;
}

/** One account's data roots: a home directory plus any config dirs that override parts of it. */
export interface HistoryHome {
  readonly home: string;
  readonly claudeConfigDir?: string | undefined;
  readonly codexHome?: string | undefined;
  readonly xdgDataHome?: string | undefined;
}

export const historyLocationsFor = (homes: ReadonlyArray<HistoryHome>): HistoryLocations => {
  const unique = (paths: ReadonlyArray<string | undefined>) => [
    ...new Set(paths.filter((p): p is string => !!p)),
  ];
  return {
    claude: unique(homes.flatMap((h) => [h.claudeConfigDir, NodePath.join(h.home, ".claude")])).map(
      (p) => NodePath.join(p, "projects"),
    ),
    codex: unique(homes.map((h) => h.codexHome ?? NodePath.join(h.home, ".codex"))).map((p) =>
      NodePath.join(p, "sessions"),
    ),
    opencode: unique(
      homes.map((h) =>
        NodePath.join(
          h.xdgDataHome ?? NodePath.join(h.home, ".local", "share"),
          "opencode",
          "opencode.db",
        ),
      ),
    ),
    antigravity: unique(
      homes.flatMap((h) => [
        NodePath.join(h.home, ".gemini", "antigravity-cli", "conversation_summaries.db"),
        NodePath.join(h.home, ".gemini", "antigravity", "conversation_summaries.db"),
      ]),
    ),
  };
};

export const defaultHistoryHome = (home = NodeOS.homedir(), env = process.env): HistoryHome => ({
  home,
  claudeConfigDir: env.CLAUDE_CONFIG_DIR,
  codexHome: env.CODEX_HOME,
  xdgDataHome: env.XDG_DATA_HOME,
});

const defaultHistoryLocations = () => historyLocationsFor([defaultHistoryHome()]);

const normalize = (path: string) => {
  try {
    return NodeFS.realpathSync(path);
  } catch {
    return NodePath.resolve(path);
  }
};

const belongsTo = (cwd: string, root: string) => {
  if (cwd === "") return false;
  const a = normalize(cwd);
  const b = normalize(root);
  return a === b || a.startsWith(`${b}${NodePath.sep}`);
};

const clipMessage = (text: string) =>
  redact(text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}…` : text);

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object") {
        const record = part as Record<string, unknown>;
        if (
          (record.type === "text" ||
            record.type === "input_text" ||
            record.type === "output_text") &&
          typeof record.text === "string"
        )
          return record.text;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
};

const collectFiles = (raw: string, root: string, into: Set<string>) => {
  if (into.size >= 200) return;
  const rootPrefix = normalize(root);
  for (const match of raw.matchAll(
    /"(?:file_path|path|filePath|notebook_path)"\s*:\s*"([^"]{1,400})"/g,
  )) {
    const path = match[1]!;
    const absolute = NodePath.isAbsolute(path) ? path : NodePath.join(rootPrefix, path);
    if (absolute.startsWith(`${rootPrefix}/`)) into.add(NodePath.relative(rootPrefix, absolute));
  }
};

// Harness-injected turns: provider instruction files, environment blocks, slash-command echoes.
const isUserNoise = (text: string) =>
  /^\s*<(command-|local-command|system-reminder|environment_context|user_instructions|permissions)/.test(
    text,
  ) ||
  /^\s*# (AGENTS|CLAUDE|GEMINI)\.md instructions for /.test(text) ||
  // Written by Aether during a provider handoff, not by the user.
  /^\s*(Before modifying files or running project scripts, inspect the current workspace|\[Historical (user|assistant|tool)[;\]])/.test(
    text,
  );

// Aether prepends Brain context, skills or handoff guidance to a prompt; keep only what the user wrote.
const withoutAetherContext = (text: string) => {
  if (
    !/^\s*(Project Brain \(Aether|Project Brain continuity \(Aether|Workspace of record:|Active Aether skills:|Before modifying files or running project scripts)/.test(
      text,
    )
  )
    return text;
  const marker = text.lastIndexOf("\nUser message:\n");
  // Without the marker this is a standalone injected message, which isUserNoise drops.
  return marker < 0 ? text : text.slice(marker + "\nUser message:\n".length).trim();
};

const stampOf = (path: string) => {
  const stat = NodeFS.statSync(path);
  return { size: stat.size, stamp: `${stat.size}:${Math.round(stat.mtimeMs)}` };
};

const readLines = (path: string): ReadonlyArray<string> | null => {
  const { size } = stampOf(path);
  if (size > MAX_FILE_BYTES) return null;
  return NodeFS.readFileSync(path, "utf8").split("\n");
};

const parseJson = (line: string): Record<string, unknown> | null => {
  if (line.trim() === "") return null;
  try {
    const value: unknown = JSON.parse(line);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const parseClaudeSession = (path: string, root: string, stamp: string): ParsedSession | null => {
  const lines = readLines(path);
  if (!lines) return null;
  let cwd = "";
  let sessionId = NodePath.basename(path, ".jsonl");
  let first: string | null = null;
  let last: string | null = null;
  let summary: string | null = null;
  const messages: Array<AetherHistoryMessage> = [];
  const files = new Set<string>();
  let count = 0;
  for (const line of lines) {
    const entry = parseJson(line);
    if (!entry) continue;
    if (typeof entry.cwd === "string" && cwd === "") cwd = entry.cwd;
    if (typeof entry.sessionId === "string") sessionId = entry.sessionId;
    if (entry.type === "summary" && typeof entry.summary === "string") summary = entry.summary;
    const at = typeof entry.timestamp === "string" ? entry.timestamp : null;
    if (at) {
      first ??= at;
      last = at;
    }
    if (entry.type !== "user" && entry.type !== "assistant") continue;
    if (entry.isMeta === true || entry.isSidechain === true) continue;
    collectFiles(line, root, files);
    const message = entry.message as Record<string, unknown> | undefined;
    const text = withoutAetherContext(textOf(message?.content).trim());
    if (text === "" || (entry.type === "user" && isUserNoise(text))) continue;
    count++;
    if (messages.length < MAX_MESSAGES)
      messages.push({ role: entry.type as string, text: clipMessage(text), at });
  }
  if (!belongsTo(cwd, root) || count === 0) return null;
  const title =
    summary ?? messages.find((m) => m.role === "user")?.text.split("\n")[0] ?? sessionId;
  return {
    provider: "claudeAgent",
    sessionId,
    title: title.slice(0, 160),
    cwd,
    startedAt: first,
    updatedAt: last,
    messages,
    summaryOnly: false,
    messageCount: count,
    files: [...files],
    sourcePath: path,
    sourceStamp: stamp,
  };
};

// Reads only the start of a file: a long Codex history is gigabytes, and most sessions belong to other projects.
const readHead = (path: string, bytes: number) => {
  let fd: number | null = null;
  try {
    fd = NodeFS.openSync(path, "r");
    const buffer = Buffer.alloc(bytes);
    return buffer.toString("utf8", 0, NodeFS.readSync(fd, buffer, 0, bytes, 0));
  } catch {
    return "";
  } finally {
    if (fd !== null) NodeFS.closeSync(fd);
  }
};

const parseCodexSession = (path: string, root: string, stamp: string): ParsedSession | null => {
  const lines = readLines(path);
  if (!lines) return null;
  let cwd = "";
  let sessionId = NodePath.basename(path, ".jsonl");
  let first: string | null = null;
  let last: string | null = null;
  const messages: Array<AetherHistoryMessage> = [];
  const files = new Set<string>();
  let count = 0;
  for (const line of lines) {
    const entry = parseJson(line);
    if (!entry) continue;
    const payload = (entry.payload ?? {}) as Record<string, unknown>;
    const at = typeof entry.timestamp === "string" ? entry.timestamp : null;
    if (at) {
      first ??= at;
      last = at;
    }
    if (entry.type === "session_meta") {
      if (typeof payload.cwd === "string") cwd = payload.cwd;
      if (typeof payload.id === "string") sessionId = payload.id;
      continue;
    }
    if (cwd !== "" && !belongsTo(cwd, root)) return null;
    if (entry.type !== "response_item") continue;
    if (payload.type === "function_call" || payload.type === "custom_tool_call") {
      collectFiles(
        typeof payload.arguments === "string" ? payload.arguments.replaceAll('\\"', '"') : line,
        root,
        files,
      );
      continue;
    }
    if (payload.type !== "message" || (payload.role !== "user" && payload.role !== "assistant"))
      continue;
    const text = withoutAetherContext(textOf(payload.content).trim());
    if (text === "" || (payload.role === "user" && isUserNoise(text))) continue;
    count++;
    if (messages.length < MAX_MESSAGES)
      messages.push({ role: payload.role as string, text: clipMessage(text), at });
  }
  if (!belongsTo(cwd, root) || count === 0) return null;
  const title = messages.find((m) => m.role === "user")?.text.split("\n")[0] ?? sessionId;
  return {
    provider: "codex",
    sessionId,
    title: title.slice(0, 160),
    cwd,
    startedAt: first,
    updatedAt: last,
    messages,
    summaryOnly: false,
    messageCount: count,
    files: [...files],
    sourcePath: path,
    sourceStamp: stamp,
  };
};

const iso = (value: unknown) => {
  if (typeof value === "number") return new Date(value > 1e12 ? value : value * 1000).toISOString();
  if (typeof value === "string" && value !== "") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }
  return null;
};

/** OpenCode keeps sessions in SQLite; only the session, message and part tables are read. */
const parseOpenCodeDatabase = (path: string, root: string): ReadonlyArray<ParsedSession> => {
  const db = new NodeSqlite.DatabaseSync(path, { readOnly: true });
  try {
    const sessions = db
      .prepare(
        "SELECT id, directory, title, time_created, time_updated FROM session WHERE time_archived IS NULL OR time_archived = 0",
      )
      .all() as unknown as Array<{
      id: string;
      directory: string;
      title: string;
      time_created: number;
      time_updated: number;
    }>;
    const out: Array<ParsedSession> = [];
    const messageRows = db.prepare(
      "SELECT id, data, time_created FROM message WHERE session_id = ? ORDER BY time_created",
    );
    const partRows = db.prepare(
      "SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created",
    );
    for (const session of sessions) {
      if (!belongsTo(session.directory, root)) continue;
      const parts = new Map<string, Array<string>>();
      const files = new Set<string>();
      for (const part of partRows.all(session.id) as unknown as Array<{
        message_id: string;
        data: string;
      }>) {
        const data = parseJson(part.data);
        if (data?.type === "text" && typeof data.text === "string" && data.synthetic !== true) {
          parts.set(part.message_id, [...(parts.get(part.message_id) ?? []), data.text]);
        } else if (data?.type === "tool") collectFiles(part.data, root, files);
      }
      const messages: Array<AetherHistoryMessage> = [];
      let count = 0;
      for (const row of messageRows.all(session.id) as unknown as Array<{
        id: string;
        data: string;
        time_created: number;
      }>) {
        const role = parseJson(row.data)?.role;
        const text = (parts.get(row.id) ?? []).join("\n").trim();
        if ((role !== "user" && role !== "assistant") || text === "") continue;
        count++;
        if (messages.length < MAX_MESSAGES)
          messages.push({ role, text: clipMessage(text), at: iso(row.time_created) });
      }
      if (count === 0) continue;
      out.push({
        provider: "opencode",
        sessionId: session.id,
        title: (session.title || messages[0]?.text.split("\n")[0] || session.id).slice(0, 160),
        cwd: session.directory,
        startedAt: iso(session.time_created),
        updatedAt: iso(session.time_updated),
        messages,
        summaryOnly: false,
        messageCount: count,
        files: [...files],
        sourcePath: path,
        sourceStamp: String(session.time_updated),
      });
    }
    return out;
  } finally {
    db.close();
  }
};

const workspacePaths = (value: string): ReadonlyArray<string> => {
  const raw = (() => {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [value];
    } catch {
      return value.split(/[\s,]+/);
    }
  })();
  return raw
    .filter(Boolean)
    .map((uri) => (uri.startsWith("file://") ? decodeURIComponent(new URL(uri).pathname) : uri));
};

/** Antigravity transcripts are opaque protobuf; its own summary index is the readable record. */
const parseAntigravitySummaries = (path: string, root: string): ReadonlyArray<ParsedSession> => {
  const db = new NodeSqlite.DatabaseSync(path, { readOnly: true });
  try {
    const rows = db
      .prepare(
        "SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris FROM conversation_summaries",
      )
      .all() as unknown as Array<{
      conversation_id: string;
      title: string;
      preview: string;
      step_count: number;
      last_modified_time: string | number;
      workspace_uris: string;
    }>;
    return rows.flatMap((row) => {
      const cwd = workspacePaths(row.workspace_uris).find((p) => belongsTo(p, root));
      if (!cwd || !row.conversation_id) return [];
      const updatedAt = iso(row.last_modified_time);
      return [
        {
          provider: "antigravity" as const,
          sessionId: row.conversation_id,
          title: (row.title || row.preview || row.conversation_id).slice(0, 160),
          cwd,
          startedAt: null,
          updatedAt,
          messages: row.preview
            ? [{ role: "summary", text: clipMessage(row.preview), at: updatedAt }]
            : [],
          summaryOnly: true,
          messageCount: Number(row.step_count) || 0,
          files: [],
          sourcePath: path,
          sourceStamp: `${row.last_modified_time}:${row.step_count}`,
        },
      ];
    });
  } finally {
    db.close();
  }
};

const claudeDirName = (root: string) => normalize(root).replace(/[^a-zA-Z0-9]/g, "-");

const listDir = (dir: string) => {
  try {
    return NodeFS.readdirSync(dir);
  } catch {
    return [];
  }
};

export const indexHistory = (
  db: AetherDb,
  projectId: string,
  root: string,
  locations: HistoryLocations = defaultHistoryLocations(),
): AetherHistoryIndexResult => {
  const known = new Map(
    (
      db
        .prepare("SELECT key, source_stamp FROM history_sessions WHERE project_id = ?")
        .all(projectId) as unknown as Array<{ key: string; source_stamp: string }>
    ).map((r) => [r.key, r.source_stamp]),
  );
  const results: Array<AetherHistoryIndexResult["providers"][number]> = [];
  const save = (session: ParsedSession) => {
    const key = `${session.provider}:${session.sessionId}`;
    // Dedupe: one row per provider session, whichever file or copy it came from.
    if (known.get(key) === session.sourceStamp) return false;
    transaction(db, () => {
      db.prepare("DELETE FROM history_messages WHERE session_key = ?").run(key);
      db.prepare("DELETE FROM history_fts WHERE session_key = ?").run(key);
      db.prepare(
        `INSERT INTO history_sessions (key, project_id, provider, session_id, title, cwd, started_at, updated_at, message_count, summary_only, files_json, source_path, source_stamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET project_id = excluded.project_id, title = excluded.title, cwd = excluded.cwd, started_at = excluded.started_at,
           updated_at = excluded.updated_at, message_count = excluded.message_count, summary_only = excluded.summary_only,
           files_json = excluded.files_json, source_path = excluded.source_path, source_stamp = excluded.source_stamp`,
      ).run(
        key,
        projectId,
        session.provider,
        session.sessionId,
        redact(session.title),
        session.cwd,
        session.startedAt,
        session.updatedAt,
        session.messageCount,
        session.summaryOnly ? 1 : 0,
        JSON.stringify(session.files),
        session.sourcePath,
        session.sourceStamp,
      );
      const insert = db.prepare(
        "INSERT INTO history_messages (session_key, ordinal, role, text, at) VALUES (?, ?, ?, ?, ?)",
      );
      session.messages.forEach((message, index) =>
        insert.run(key, index, message.role, message.text, message.at),
      );
      db.prepare(
        "INSERT INTO history_fts (session_key, project_id, title, body) VALUES (?, ?, ?, ?)",
      ).run(
        key,
        projectId,
        redact(session.title),
        session.messages
          .map((m) => m.text)
          .join("\n")
          .slice(0, 400_000),
      );
    });
    known.set(key, session.sourceStamp);
    return true;
  };
  const run = (
    provider: AetherHistoryProvider,
    location: string | null,
    body: () => { scanned: number; sessions: ReadonlyArray<ParsedSession>; unchanged: number },
  ) => {
    try {
      const { scanned, sessions, unchanged } = body();
      let indexed = 0;
      let skipped = unchanged;
      for (const session of sessions) save(session) ? indexed++ : skipped++;
      results.push({ provider, location, scanned, indexed, unchanged: skipped, error: null });
    } catch (cause) {
      results.push({
        provider,
        location,
        scanned: 0,
        indexed: 0,
        unchanged: 0,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  };
  const stampQuery = db.prepare(
    "SELECT 1 FROM history_sessions WHERE project_id = ? AND source_path = ? AND source_stamp = ?",
  );
  const fileStampKnown = (path: string, stamp: string) =>
    stampQuery.get(projectId, path, stamp) !== undefined;

  const claudeRoot = locations.claude.find((dir) => NodeFS.existsSync(dir)) ?? null;
  run("claudeAgent", claudeRoot, () => {
    const sessions: Array<ParsedSession> = [];
    let scanned = 0;
    let unchanged = 0;
    const prefix = claudeDirName(root);
    for (const base of locations.claude) {
      for (const dir of listDir(base).filter(
        (name) => name === prefix || name.startsWith(`${prefix}-`),
      )) {
        for (const file of listDir(NodePath.join(base, dir)).filter((name) =>
          name.endsWith(".jsonl"),
        )) {
          const path = NodePath.join(base, dir, file);
          scanned++;
          const { stamp } = stampOf(path);
          if (fileStampKnown(path, stamp)) {
            unchanged++;
            continue;
          }
          const parsed = parseClaudeSession(path, root, stamp);
          if (parsed) sessions.push(parsed);
        }
      }
    }
    return { scanned, sessions, unchanged };
  });

  const codexRoot = locations.codex.find((dir) => NodeFS.existsSync(dir)) ?? null;
  run("codex", codexRoot, () => {
    const sessions: Array<ParsedSession> = [];
    let scanned = 0;
    let unchanged = 0;
    const walk = (dir: string, depth: number) => {
      for (const name of listDir(dir)) {
        const path = NodePath.join(dir, name);
        if (depth < 3 && /^\d+$/.test(name)) walk(path, depth + 1);
        else if (name.endsWith(".jsonl")) {
          scanned++;
          const { stamp } = stampOf(path);
          if (fileStampKnown(path, stamp)) {
            unchanged++;
            continue;
          }
          // The session_meta line comes first; skip files from other projects without parsing them.
          const head = readHead(path, 32_768);
          const cwd = /"cwd"\s*:\s*"([^"]+)"/.exec(head)?.[1];
          if (cwd && !belongsTo(cwd, root)) continue;
          const parsed = parseCodexSession(path, root, stamp);
          if (parsed) sessions.push(parsed);
        }
      }
    };
    for (const base of locations.codex) walk(base, 0);
    return { scanned, sessions, unchanged };
  });

  for (const [provider, paths, parse] of [
    ["opencode", locations.opencode, parseOpenCodeDatabase],
    ["antigravity", locations.antigravity, parseAntigravitySummaries],
  ] as const) {
    const existing = paths.filter((path) => NodeFS.existsSync(path));
    run(provider, existing[0] ?? null, () => {
      const sessions = existing.flatMap((path) => parse(path, root));
      return { scanned: sessions.length, sessions, unchanged: 0 };
    });
  }
  db.prepare("UPDATE projects SET history_indexed_at = ? WHERE project_id = ?").run(
    nowIso(),
    projectId,
  );
  return { providers: results, indexedAt: nowIso() };
};

interface SessionRow {
  key: string;
  provider: string;
  session_id: string;
  title: string;
  cwd: string;
  started_at: string | null;
  updated_at: string | null;
  message_count: number;
  summary_only: number;
  files_json: string;
}

const toSession = (row: SessionRow, snippet?: string): AetherHistorySession => ({
  key: row.key,
  provider: row.provider as AetherHistoryProvider,
  sessionId: row.session_id,
  title: row.title,
  cwd: row.cwd,
  startedAt: row.started_at,
  updatedAt: row.updated_at,
  messageCount: row.message_count,
  summaryOnly: row.summary_only === 1,
  files: JSON.parse(row.files_json),
  ...(snippet ? { snippet } : {}),
});

export const countHistory = (db: AetherDb, projectId: string) =>
  Number(
    (
      db
        .prepare("SELECT count(*) AS n FROM history_sessions WHERE project_id = ?")
        .get(projectId) as { n: number }
    ).n,
  );

export const searchHistory = (
  db: AetherDb,
  input: AetherHistorySearchInput,
): ReadonlyArray<AetherHistorySession> => {
  const filters = ["s.project_id = ?"];
  const params: Array<string | number> = [input.projectId];
  if (input.provider) {
    filters.push("s.provider = ?");
    params.push(input.provider);
  }
  if (input.from) {
    filters.push("coalesce(s.updated_at, s.started_at) >= ?");
    params.push(input.from);
  }
  if (input.to) {
    filters.push("coalesce(s.started_at, s.updated_at) <= ?");
    params.push(input.to);
  }
  const limit = Math.min(input.limit ?? 100, 300);
  const query = input.query ? ftsQuery(input.query) : null;
  if (query) {
    const rows = db
      .prepare(
        `SELECT s.*, snippet(history_fts, 3, '«', '»', '…', 18) AS snip FROM history_fts f JOIN history_sessions s ON s.key = f.session_key
         WHERE history_fts MATCH ? AND ${filters.join(" AND ")} ORDER BY bm25(history_fts, 0, 0, 3.0, 1.0) LIMIT ?`,
      )
      .all(query, ...params, limit) as unknown as Array<SessionRow & { snip: string }>;
    return rows.map((row) => toSession(row, row.snip));
  }
  const rows = db
    .prepare(
      `SELECT s.* FROM history_sessions s WHERE ${filters.join(" AND ")} ORDER BY coalesce(s.updated_at, s.started_at) DESC LIMIT ?`,
    )
    .all(...params, limit) as unknown as Array<SessionRow>;
  return rows.map((row) => toSession(row));
};

export const readHistorySession = (db: AetherDb, projectId: string, key: string) => {
  const row = db
    .prepare("SELECT * FROM history_sessions WHERE key = ? AND project_id = ?")
    .get(key, projectId) as SessionRow | undefined;
  if (!row) return null;
  const messages = db
    .prepare("SELECT role, text, at FROM history_messages WHERE session_key = ? ORDER BY ordinal")
    .all(key) as unknown as Array<AetherHistoryMessage>;
  return { session: toSession(row), messages };
};

/** A portable recap of a past session: its opening request, the latest exchange and touched files. */
export const recapSession = (detail: {
  session: AetherHistorySession;
  messages: ReadonlyArray<AetherHistoryMessage>;
}) => {
  const users = detail.messages.filter((m) => m.role === "user");
  const lastAssistant = [...detail.messages]
    .reverse()
    .find((m) => m.role === "assistant" || m.role === "summary");
  const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);
  return [
    `${detail.session.provider} session ${detail.session.sessionId} (${detail.session.startedAt ?? "?"} → ${detail.session.updatedAt ?? "?"}, ${detail.session.messageCount} messages).`,
    users[0] ? `Opening request: ${clip(users[0].text, 900)}` : "",
    users.length > 1 ? `Last request: ${clip(users[users.length - 1]!.text, 700)}` : "",
    lastAssistant ? `Last response: ${clip(lastAssistant.text, 1200)}` : "",
    detail.session.files.length > 0
      ? `Files touched: ${detail.session.files.slice(0, 25).join(", ")}`
      : "",
    detail.session.summaryOnly
      ? "Only the provider's own summary was readable; the transcript is not imported."
      : "",
  ]
    .filter(Boolean)
    .join("\n");
};
