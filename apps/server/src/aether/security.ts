// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Scanner adapters spawn external CLIs with timeouts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type {
  AetherControlStatus,
  AetherFinding,
  AetherFindingStatus,
  AetherProjectProfile,
  AetherScanner,
  AetherScanRun,
  AetherSecurityOverview,
  AetherSeverity,
  ProjectId,
} from "@t3tools/contracts";

import { SECURITY_CONTROLS } from "../security/controls.ts";
import { listRepoFiles, readText } from "./repoAnalysis.ts";
import { findSecrets, redact } from "./redact.ts";
import { type AetherDb, hash, newId, nowIso, transaction } from "./store.ts";

export interface RawFinding {
  readonly rule: string;
  readonly controlId: string | null;
  readonly title: string;
  readonly description: string;
  readonly severity: AetherSeverity;
  readonly confidence: "high" | "medium" | "low";
  readonly component: string | null;
  readonly file: string | null;
  readonly line: number | null;
  readonly evidence: string;
  readonly remediation: string;
  /** Identity shared across scanners (e.g. an advisory ID), so two tools reporting one issue store one finding. */
  readonly dedupeKey?: string | undefined;
}

export interface ScanOutcome {
  readonly status: "clean" | "findings" | "error";
  readonly findings: ReadonlyArray<RawFinding>;
  readonly message: string;
}

export interface ScannerContext {
  readonly root: string;
  readonly files: ReadonlySet<string>;
  readonly profile: AetherProjectProfile | null;
}

export interface ScannerAdapter {
  readonly id: string;
  readonly name: string;
  readonly controls: ReadonlyArray<string>;
  readonly binary: string | null;
  readonly versionArgs?: ReadonlyArray<string>;
  readonly applicable: (ctx: ScannerContext) => string | null;
  readonly run: (ctx: ScannerContext, binary: string) => Promise<ScanOutcome>;
}

const SCAN_TIMEOUT_MS = 5 * 60_000;

interface ExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

const exec = (
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  timeoutMs = SCAN_TIMEOUT_MS,
) =>
  new Promise<ExecResult>((resolve) => {
    const child = NodeChildProcess.execFile(
      command,
      [...args],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, NO_COLOR: "1", SEMGREP_SEND_METRICS: "off" },
      },
      (error, stdout, stderr) => {
        const failure = error as
          | (NodeJS.ErrnoException & { killed?: boolean; code?: number | string })
          | null;
        resolve({
          code: failure ? (typeof failure.code === "number" ? failure.code : null) : 0,
          stdout: String(stdout),
          stderr: String(stderr).slice(0, 4000),
          timedOut: failure?.killed === true,
        });
      },
    );
    child.stdin?.end();
  });

const severityOf = (value: unknown): AetherSeverity => {
  const text = String(value ?? "").toLowerCase();
  if (text.startsWith("crit")) return "critical";
  if (text.startsWith("high") || text === "error") return "high";
  if (text.startsWith("mod") || text.startsWith("med") || text === "warning") return "medium";
  if (text.startsWith("low")) return "low";
  const score = Number.parseFloat(text);
  if (!Number.isNaN(score))
    return score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : "low";
  return "medium";
};

const parseJsonOutput = (text: string): unknown => {
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error("Scanner produced no JSON output.");
  return JSON.parse(text.slice(start));
};

const isTestPath = (file: string) =>
  /(^|\/)(tests?|__tests__|fixtures?|spec|examples?)\/|\.(test|spec)\./i.test(file);

const SENSITIVE_FILES: ReadonlyArray<[RegExp, string, AetherSeverity]> = [
  [/(^|\/)\.env(\.[\w-]+)?$/, "Environment file committed", "high"],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, "SSH private key committed", "critical"],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, "Key or certificate store committed", "high"],
  [/(^|\/)\.htpasswd$/, "Password file committed", "high"],
  [
    /(^|\/)(wp-config\.php|config\/database\.yml|\.npmrc|\.pypirc|credentials(\.json)?|secrets?\.(json|ya?ml))$/i,
    "Configuration file that commonly holds credentials",
    "medium",
  ],
  [/\.(sql|dump|sqlite3?|db)(\.gz)?$/i, "Database dump or file committed", "medium"],
  [/\.(bak|old|orig|swp)$/i, "Backup or editor file committed", "low"],
];

const builtinSecrets: ScannerAdapter = {
  id: "aether-secrets",
  name: "Aether secret patterns",
  controls: ["SC-02", "SC-11"],
  binary: null,
  applicable: () => null,
  run: async ({ root, files }) => {
    const findings: Array<RawFinding> = [];
    for (const file of files) {
      if (
        /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|composer\.lock)$|\.(min\.js|map|svg|png|jpg|woff2?)$/.test(
          file,
        )
      )
        continue;
      const text = readText(root, file);
      if (!text) continue;
      for (const match of findSecrets(text)) {
        const testFile = isTestPath(file);
        findings.push({
          rule: match.patternId,
          controlId: "SC-02",
          title: `${match.label} in ${file}`,
          description: `A value matching the ${match.label} pattern appears in a working-tree file.${testFile ? " The file looks like a test or fixture; confirm whether the value is real." : ""}`,
          severity: testFile ? "low" : match.severity,
          confidence: testFile || match.patternId === "assigned-secret" ? "medium" : "high",
          component: null,
          file,
          line: match.line,
          evidence: match.redactedLine,
          remediation:
            "Remove the value from source, load it from the environment or a secret manager, and rotate it if it was ever real (SC-25).",
        });
      }
    }
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: `Scanned ${files.size} files for ${"high-signal"} secret patterns.`,
    };
  },
};

const builtinSensitiveFiles: ScannerAdapter = {
  id: "aether-sensitive-files",
  name: "Aether sensitive file check",
  controls: ["SC-23", "SC-11"],
  binary: "git",
  versionArgs: ["--version"],
  applicable: ({ root }) =>
    NodeFS.existsSync(NodePath.join(root, ".git")) ? null : "Not a git repository.",
  run: async ({ root }) => {
    const tracked = await exec("git", ["ls-files", "-z"], root, 30_000);
    if (tracked.code !== 0)
      return { status: "error", findings: [], message: tracked.stderr || "git ls-files failed." };
    const findings: Array<RawFinding> = [];
    for (const file of tracked.stdout.split("\0").filter(Boolean)) {
      if (/\.env\.(example|sample|template|dist)$/.test(file)) continue;
      const rule = SENSITIVE_FILES.find(([pattern]) => pattern.test(file));
      if (!rule) continue;
      findings.push({
        rule: `sensitive-file:${rule[1]}`,
        controlId: "SC-23",
        title: `${rule[1]}: ${file}`,
        description: "This file is tracked by git, so it is in every clone and in history.",
        severity: isTestPath(file) ? "low" : rule[2],
        confidence: "medium",
        component: null,
        file,
        line: null,
        evidence: `git ls-files lists ${file}`,
        remediation:
          "Remove it from the repository, add it to .gitignore, purge it from history if it held secrets, and rotate any exposed credentials.",
      });
    }
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: "Checked tracked files against sensitive file patterns.",
    };
  },
};

const gitleaks: ScannerAdapter = {
  id: "gitleaks",
  name: "Gitleaks (git history)",
  controls: ["SC-24", "SC-02"],
  binary: "gitleaks",
  versionArgs: ["version"],
  applicable: ({ root }) =>
    NodeFS.existsSync(NodePath.join(root, ".git")) ? null : "Not a git repository.",
  run: async ({ root }, binary) => {
    const report = NodePath.join(
      NodeOS.tmpdir(),
      `aether-gitleaks-${process.pid}-${Date.now()}.json`,
    );
    try {
      const result = await exec(
        binary,
        ["git", "--no-banner", "--redact", "--report-format", "json", "--report-path", report, "."],
        root,
      );
      if (result.timedOut) return { status: "error", findings: [], message: "Gitleaks timed out." };
      if (!NodeFS.existsSync(report))
        return {
          status: "error",
          findings: [],
          message: result.stderr || "Gitleaks wrote no report.",
        };
      const entries = parseJsonOutput(NodeFS.readFileSync(report, "utf8")) as Array<
        Record<string, unknown>
      >;
      const findings = entries.map((entry): RawFinding => ({
        rule: String(entry.RuleID ?? "gitleaks"),
        controlId: "SC-24",
        title: `${String(entry.Description ?? entry.RuleID)} in ${String(entry.File)}`,
        description: `Gitleaks found a secret${entry.Commit ? ` in commit ${String(entry.Commit).slice(0, 10)}` : ""}. Values in history stay exposed after the file changes.`,
        severity: "high",
        confidence: "high",
        component: null,
        file: String(entry.File ?? "") || null,
        line: typeof entry.StartLine === "number" ? entry.StartLine : null,
        evidence: [
          entry.Commit ? `commit ${String(entry.Commit).slice(0, 10)}` : "",
          redact(String(entry.Match ?? "")).slice(0, 200),
        ]
          .filter(Boolean)
          .join(" · "),
        dedupeKey: `secret:${String(entry.RuleID)}:${String(entry.File)}:${String(entry.StartLine)}:${String(entry.Commit ?? "")}`,
        remediation:
          "Rotate the credential first, then remove it from history (git filter-repo) and record the remediation (SC-25).",
      }));
      return {
        status: findings.length > 0 ? "findings" : "clean",
        findings,
        message: `Gitleaks scanned the git history.`,
      };
    } finally {
      NodeFS.rmSync(report, { force: true });
    }
  },
};

const advisoryKey = (pkg: string, ...texts: ReadonlyArray<string | undefined>) => {
  const id = texts
    .join(" ")
    .match(/\b(GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}|CVE-\d{4}-\d{4,})\b/i)?.[0];
  return id ? `advisory:${pkg.replace(/@[^@/]+$/, "")}:${id.toUpperCase()}` : undefined;
};

const dependencyFinding = (input: {
  pkg: string;
  title: string;
  severity: unknown;
  url?: string | undefined;
  range?: string | undefined;
  manifest: string;
  tool: string;
  fix?: string | undefined;
}): RawFinding => ({
  dedupeKey: advisoryKey(input.pkg, input.url, input.title),
  rule: `${input.tool}:${input.pkg}:${input.title}`,
  controlId: "SC-21",
  title: `${input.pkg}: ${input.title}`,
  description: `${input.tool} reports a known vulnerability in ${input.pkg}${input.range ? ` (${input.range})` : ""}.`,
  severity: severityOf(input.severity),
  confidence: "high",
  component: input.pkg,
  file: input.manifest,
  line: null,
  evidence:
    [input.url, input.range ? `affected: ${input.range}` : ""].filter(Boolean).join(" · ") ||
    input.title,
  remediation:
    input.fix ??
    "Upgrade to a patched version, or record an accepted risk with a reason and review date.",
});

const npmAudit: ScannerAdapter = {
  id: "npm-audit",
  name: "npm / pnpm audit",
  controls: ["SC-21"],
  binary: "npm",
  applicable: ({ files }) =>
    files.has("package-lock.json") || files.has("pnpm-lock.yaml")
      ? null
      : "No package-lock.json or pnpm-lock.yaml at the root.",
  run: async ({ root, files }) => {
    const pnpm = files.has("pnpm-lock.yaml") && !files.has("package-lock.json");
    const result = pnpm
      ? await exec("corepack", ["pnpm", "audit", "--json"], root)
      : await exec("npm", ["audit", "--json", "--package-lock-only"], root);
    if (result.timedOut) return { status: "error", findings: [], message: "Audit timed out." };
    let json: Record<string, unknown>;
    try {
      json = parseJsonOutput(result.stdout) as Record<string, unknown>;
    } catch {
      return {
        status: "error",
        findings: [],
        message: redact(result.stderr || "Audit output was not JSON."),
      };
    }
    if (json.error)
      return {
        status: "error",
        findings: [],
        message: redact(JSON.stringify(json.error).slice(0, 400)),
      };
    const findings: Array<RawFinding> = [];
    const manifest = pnpm ? "pnpm-lock.yaml" : "package-lock.json";
    for (const advisory of Object.values(
      (json.advisories ?? {}) as Record<string, Record<string, unknown>>,
    )) {
      findings.push(
        dependencyFinding({
          pkg: String(advisory.module_name),
          title: String(advisory.title),
          severity: advisory.severity,
          url: String(advisory.url ?? ""),
          range: String(advisory.vulnerable_versions ?? ""),
          manifest,
          tool: "pnpm audit",
          fix: advisory.patched_versions
            ? `Upgrade to ${String(advisory.patched_versions)}.`
            : undefined,
        }),
      );
    }
    for (const [pkg, vuln] of Object.entries(
      (json.vulnerabilities ?? {}) as Record<string, Record<string, unknown>>,
    )) {
      const via = (Array.isArray(vuln.via) ? vuln.via : []).filter(
        (entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null,
      );
      if (via.length === 0) continue;
      for (const source of via) {
        findings.push(
          dependencyFinding({
            pkg,
            title: String(source.title ?? "vulnerability"),
            severity: source.severity ?? vuln.severity,
            url: String(source.url ?? ""),
            range: String(source.range ?? vuln.range ?? ""),
            manifest,
            tool: "npm audit",
          }),
        );
      }
    }
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: `${pnpm ? "pnpm" : "npm"} audit checked the lockfile against the registry advisory database.`,
    };
  },
};

const composerAudit: ScannerAdapter = {
  id: "composer-audit",
  name: "Composer audit",
  controls: ["SC-21"],
  binary: "composer",
  applicable: ({ files }) => (files.has("composer.lock") ? null : "No composer.lock at the root."),
  run: async ({ root }, binary) => {
    const result = await exec(
      binary,
      ["audit", "--format=json", "--locked", "--no-interaction", "--no-plugins", "--no-scripts"],
      root,
    );
    if (result.timedOut)
      return { status: "error", findings: [], message: "Composer audit timed out." };
    let json: Record<string, unknown>;
    try {
      json = parseJsonOutput(result.stdout) as Record<string, unknown>;
    } catch {
      return {
        status: "error",
        findings: [],
        message: redact(result.stderr || "Composer output was not JSON."),
      };
    }
    const findings: Array<RawFinding> = [];
    for (const [pkg, advisories] of Object.entries(
      (json.advisories ?? {}) as Record<string, ReadonlyArray<Record<string, unknown>>>,
    )) {
      for (const advisory of Object.values(advisories)) {
        findings.push(
          dependencyFinding({
            pkg,
            title: String(advisory.title ?? advisory.cve ?? "advisory"),
            severity: advisory.severity ?? "medium",
            url: String(advisory.link ?? ""),
            range: String(advisory.affectedVersions ?? ""),
            manifest: "composer.lock",
            tool: "composer audit",
          }),
        );
      }
    }
    for (const [pkg, replacement] of Object.entries(
      (json.abandoned ?? {}) as Record<string, unknown>,
    )) {
      findings.push({
        ...dependencyFinding({
          pkg,
          title: "abandoned package",
          severity: "low",
          manifest: "composer.lock",
          tool: "composer audit",
          fix: replacement ? `Replace with ${String(replacement)}.` : "Replace the package.",
        }),
        controlId: "SC-22",
      });
    }
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: "Composer audit checked composer.lock.",
    };
  },
};

// Sources OSV-Scanner extracts; without one it exits with "No package sources found".
const OSV_LOCKFILES =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|composer\.lock|requirements[\w.-]*\.txt|poetry\.lock|Pipfile\.lock|pdm\.lock|uv\.lock|go\.mod|Cargo\.lock|Gemfile\.lock|gems\.locked|pom\.xml|gradle\.lockfile|buildscript-gradle\.lockfile|packages\.lock\.json|pubspec\.lock|mix\.lock|renv\.lock|conan\.lock)$/;

const osvScanner: ScannerAdapter = {
  id: "osv-scanner",
  name: "OSV-Scanner",
  controls: ["SC-21"],
  binary: "osv-scanner",
  applicable: ({ files }) =>
    [...files].some((file) => OSV_LOCKFILES.test(file))
      ? null
      : "No lockfile or dependency manifest OSV-Scanner can read.",
  run: async ({ root }, binary) => {
    const result = await exec(binary, ["scan", "source", "--format", "json", "-r", "."], root);
    if (result.timedOut)
      return { status: "error", findings: [], message: "OSV-Scanner timed out." };
    let json: Record<string, unknown>;
    try {
      json = parseJsonOutput(result.stdout) as Record<string, unknown>;
    } catch {
      return {
        status: "error",
        findings: [],
        message: redact(result.stderr || "OSV-Scanner output was not JSON."),
      };
    }
    const findings: Array<RawFinding> = [];
    for (const source of (json.results ?? []) as ReadonlyArray<Record<string, unknown>>) {
      const manifest = NodePath.relative(
        root,
        String((source.source as Record<string, unknown> | undefined)?.path ?? ""),
      );
      for (const pkg of (source.packages ?? []) as ReadonlyArray<Record<string, unknown>>) {
        const info = (pkg.package ?? {}) as Record<string, unknown>;
        const groups = (pkg.groups ?? []) as ReadonlyArray<Record<string, unknown>>;
        for (const vuln of (pkg.vulnerabilities ?? []) as ReadonlyArray<Record<string, unknown>>) {
          const group = groups.find((g) => Array.isArray(g.ids) && g.ids.includes(vuln.id));
          findings.push(
            dependencyFinding({
              pkg: `${String(info.name)}@${String(info.version)}`,
              title: `${String(vuln.id)} ${String(vuln.summary ?? "")}`.trim(),
              severity:
                group?.max_severity ??
                (vuln.database_specific as Record<string, unknown> | undefined)?.severity,
              url: `https://osv.dev/vulnerability/${String(vuln.id)}`,
              manifest,
              tool: "OSV-Scanner",
            }),
          );
        }
      }
    }
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: "OSV-Scanner checked lockfiles against osv.dev.",
    };
  },
};

// Semgrep hides matched lines ("requires login") for logged-out users, so read them from the working tree.
const sourceLines = (root: string, file: string, start: number, end: number, reported: string) => {
  if (reported && reported !== "requires login") return redact(reported).slice(0, 240);
  if (!file || !Number.isFinite(start) || start < 1) return reported;
  const lines = readText(root, file)?.split("\n") ?? [];
  const last = Math.min(Number.isFinite(end) ? end : start, start + 3);
  return (
    redact(
      lines
        .slice(start - 1, last)
        .join("\n")
        .trim(),
    ).slice(0, 240) || reported
  );
};

const semgrep: ScannerAdapter = {
  id: "semgrep",
  name: "Semgrep (static analysis)",
  controls: ["SC-06", "SC-07", "SC-10"],
  binary: "semgrep",
  applicable: ({ profile }) =>
    profile && profile.languages.length === 0 ? "No supported source languages." : null,
  run: async ({ root }, binary) => {
    const result = await exec(
      binary,
      ["scan", "--config", "p/default", "--json", "--quiet", "--metrics", "off"],
      root,
    );
    if (result.timedOut) return { status: "error", findings: [], message: "Semgrep timed out." };
    let json: Record<string, unknown>;
    try {
      json = parseJsonOutput(result.stdout) as Record<string, unknown>;
    } catch {
      return {
        status: "error",
        findings: [],
        message: redact(result.stderr || "Semgrep output was not JSON."),
      };
    }
    const findings = ((json.results ?? []) as ReadonlyArray<Record<string, unknown>>).map(
      (entry): RawFinding => {
        const extra = (entry.extra ?? {}) as Record<string, unknown>;
        const rule = String(entry.check_id ?? "semgrep");
        return {
          rule,
          controlId: /sql/i.test(rule) ? "SC-10" : /xss|html/i.test(rule) ? "SC-07" : "SC-06",
          title: `${rule.split(".").pop()} in ${String(entry.path)}`,
          description: redact(String(extra.message ?? rule)).slice(0, 1000),
          severity: severityOf(extra.severity),
          confidence: "medium",
          component: null,
          file: String(entry.path ?? "") || null,
          line: Number((entry.start as Record<string, unknown> | undefined)?.line) || null,
          evidence: sourceLines(
            root,
            String(entry.path ?? ""),
            Number((entry.start as Record<string, unknown> | undefined)?.line),
            Number((entry.end as Record<string, unknown> | undefined)?.line),
            String(extra.lines ?? ""),
          ),
          remediation:
            "Review the flagged code; fix it or mark the finding a false positive with a reason.",
        };
      },
    );
    return {
      status: findings.length > 0 ? "findings" : "clean",
      findings,
      message: "Semgrep ran the p/default ruleset with metrics off.",
    };
  },
};

const SCANNERS: ReadonlyArray<ScannerAdapter> = [
  builtinSecrets,
  builtinSensitiveFiles,
  gitleaks,
  npmAudit,
  composerAudit,
  osvScanner,
  semgrep,
];

const versionCache = new Map<string, { at: number; version: string | null; path: string | null }>();

const resolveBinary = async (binary: string, args: ReadonlyArray<string>, cwd: string) => {
  const cached = versionCache.get(binary);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached;
  const candidates = [
    binary,
    NodePath.join(NodeOS.homedir(), ".local", "bin", binary),
    NodePath.join(NodeOS.homedir(), "go", "bin", binary),
  ];
  for (const candidate of candidates) {
    const result = await exec(candidate, args, cwd, 10_000);
    if (result.code === 0 || result.stdout.trim() !== "") {
      const entry = {
        at: Date.now(),
        version: (result.stdout || result.stderr).trim().split("\n")[0]!.slice(0, 80),
        path: candidate,
      };
      versionCache.set(binary, entry);
      return entry;
    }
  }
  const missing = { at: Date.now(), version: null, path: null };
  versionCache.set(binary, missing);
  return missing;
};

const describeScanners = async (
  ctx: ScannerContext,
): Promise<ReadonlyArray<AetherScanner & { binaryPath: string | null }>> =>
  Promise.all(
    SCANNERS.map(async (scanner) => {
      const resolved = scanner.binary
        ? await resolveBinary(scanner.binary, scanner.versionArgs ?? ["--version"], ctx.root)
        : { version: "built-in", path: "" };
      const reason = scanner.applicable(ctx);
      return {
        id: scanner.id,
        name: scanner.name,
        available: resolved.path !== null,
        version: resolved.version,
        applicable: reason === null,
        reason:
          resolved.path === null ? `${scanner.binary} is not installed.` : (reason ?? "Ready."),
        controls: [...scanner.controls],
        binaryPath: resolved.path,
      };
    }),
  );

const scannerContext = (root: string, profile: AetherProjectProfile | null): ScannerContext => ({
  root,
  files: new Set(listRepoFiles(root)),
  profile,
});

const currentRevision = async (root: string) => {
  const result = await exec("git", ["rev-parse", "HEAD"], root, 10_000);
  return result.code === 0 ? result.stdout.trim() : null;
};

export const runScans = async (
  db: AetherDb,
  projectId: string,
  root: string,
  profile: AetherProjectProfile | null,
  only?: ReadonlyArray<string>,
) => {
  const ctx = scannerContext(root, profile);
  const revision = await currentRevision(root);
  const described = await describeScanners(ctx);
  const runs: Array<AetherScanRun> = [];
  for (const scanner of SCANNERS) {
    if (only && only.length > 0 && !only.includes(scanner.id)) continue;
    const info = described.find((entry) => entry.id === scanner.id)!;
    const startedAt = nowIso();
    let outcome: {
      status: AetherScanRun["status"];
      findings: ReadonlyArray<RawFinding>;
      message: string;
    };
    if (!info.available) outcome = { status: "unavailable", findings: [], message: info.reason };
    else if (!info.applicable)
      outcome = { status: "not-applicable", findings: [], message: info.reason };
    else {
      try {
        outcome = await scanner.run(ctx, info.binaryPath || scanner.binary || "");
      } catch (cause) {
        outcome = {
          status: "error",
          findings: [],
          message: redact(cause instanceof Error ? cause.message : String(cause)),
        };
      }
    }
    const run: AetherScanRun = {
      id: newId("scan"),
      scanner: scanner.id,
      status: outcome.status,
      revision,
      findings: outcome.findings.length,
      message: outcome.message,
      startedAt,
      finishedAt: nowIso(),
    };
    transaction(db, () => {
      db.prepare(
        "INSERT INTO scan_runs (id, project_id, scanner, status, revision, findings, message, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(
        run.id,
        projectId,
        run.scanner,
        run.status,
        run.revision,
        run.findings,
        run.message,
        run.startedAt,
        run.finishedAt,
      );
      const seen = new Set<string>();
      for (const finding of outcome.findings) {
        const fingerprint = finding.dedupeKey
          ? hash(finding.dedupeKey)
          : hash(scanner.id, finding.rule, finding.file ?? "", finding.evidence);
        if (seen.has(fingerprint)) continue;
        seen.add(fingerprint);
        const now = nowIso();
        db.prepare(
          `INSERT INTO findings (id, project_id, fingerprint, control_id, title, description, severity, confidence, component, file, line, source, evidence, remediation, status, revision, note, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?)
           ON CONFLICT (project_id, fingerprint) DO UPDATE SET last_seen_at = excluded.last_seen_at, revision = excluded.revision, line = excluded.line,
             severity = excluded.severity,
             source = CASE WHEN (',' || findings.source || ',') LIKE ('%,' || excluded.source || ',%') THEN findings.source ELSE findings.source || ',' || excluded.source END,
             status = CASE WHEN findings.status IN ('remediated', 'verified') THEN 'open' ELSE findings.status END`,
        ).run(
          newId("find"),
          projectId,
          fingerprint,
          finding.controlId,
          redact(finding.title),
          redact(finding.description),
          finding.severity,
          finding.confidence,
          finding.component,
          finding.file,
          finding.line,
          scanner.id,
          redact(finding.evidence),
          finding.remediation,
          revision,
          now,
          now,
        );
      }
      // A finding this scanner no longer reports at this revision is remediated, pending independent verification.
      if (outcome.status === "clean" || outcome.status === "findings") {
        const stale = db
          .prepare(
            "SELECT id, fingerprint, source FROM findings WHERE project_id = ? AND (',' || source || ',') LIKE ? AND status = 'open'",
          )
          .all(projectId, `%,${scanner.id},%`) as unknown as Array<{
          id: string;
          fingerprint: string;
          source: string;
        }>;
        for (const row of stale) {
          if (seen.has(row.fingerprint)) continue;
          const others = row.source.split(",").filter((source) => source !== scanner.id);
          // Another scanner still vouches for this finding; only drop this scanner from its sources.
          if (others.length > 0)
            db.prepare("UPDATE findings SET source = ? WHERE id = ?").run(others.join(","), row.id);
          else
            db.prepare(
              "UPDATE findings SET status = 'remediated', note = ?, last_seen_at = ? WHERE id = ?",
            ).run(
              `Not reported by ${scanner.id} at ${revision?.slice(0, 10) ?? "working tree"}.`,
              nowIso(),
              row.id,
            );
        }
      }
    });
    runs.push(run);
  }
  return runs;
};

interface FindingRow {
  id: string;
  project_id: string;
  control_id: string | null;
  title: string;
  description: string;
  severity: string;
  confidence: string;
  component: string | null;
  file: string | null;
  line: number | null;
  source: string;
  evidence: string;
  remediation: string;
  status: string;
  revision: string | null;
  note: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

const toFinding = (row: FindingRow): AetherFinding => ({
  id: row.id,
  projectId: row.project_id as ProjectId,
  controlId: row.control_id,
  title: row.title,
  description: row.description,
  severity: row.severity as AetherSeverity,
  confidence: row.confidence as AetherFinding["confidence"],
  component: row.component,
  file: row.file,
  line: row.line,
  source: row.source,
  evidence: row.evidence,
  remediation: row.remediation,
  status: row.status as AetherFindingStatus,
  revision: row.revision,
  note: row.note,
  firstSeenAt: row.first_seen_at,
  lastSeenAt: row.last_seen_at,
});

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;

export const listFindings = (db: AetherDb, projectId: string) =>
  (
    db
      .prepare("SELECT * FROM findings WHERE project_id = ? ORDER BY last_seen_at DESC LIMIT 2000")
      .all(projectId) as unknown as Array<FindingRow>
  )
    .map(toFinding)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

export const countOpenFindings = (db: AetherDb, projectId: string) =>
  Number(
    (
      db
        .prepare("SELECT count(*) AS n FROM findings WHERE project_id = ? AND status = 'open'")
        .get(projectId) as { n: number }
    ).n,
  );

export const updateFinding = (
  db: AetherDb,
  projectId: string,
  id: string,
  status: AetherFindingStatus,
  note?: string,
) => {
  if ((status === "false-positive" || status === "accepted-risk") && !note?.trim()) {
    throw new Error(`Marking a finding ${status} needs a reason.`);
  }
  const result = db
    .prepare(
      "UPDATE findings SET status = ?, note = coalesce(?, note) WHERE id = ? AND project_id = ?",
    )
    .run(status, note ?? null, id, projectId);
  if (result.changes === 0) throw new Error(`Finding ${id} does not exist in this project.`);
};

export const updateControl = (
  db: AetherDb,
  projectId: string,
  id: string,
  status: AetherControlStatus["status"],
  note: string,
  revision: string | null,
) => {
  if (!SECURITY_CONTROLS.some((control) => control.id === id))
    throw new Error(`Unknown control ${id}.`);
  if (status === "verified" && note.trim().length < 10)
    throw new Error("Verifying a control needs a description of the evidence reviewed.");
  db.prepare(
    `INSERT INTO control_state (project_id, control_id, status, note, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (project_id, control_id) DO UPDATE SET status = excluded.status, note = excluded.note, revision = excluded.revision, updated_at = excluded.updated_at`,
  ).run(projectId, id, status, redact(note), revision, nowIso());
};

export const securityOverview = async (
  db: AetherDb,
  projectId: string,
  root: string,
  profile: AetherProjectProfile | null,
): Promise<AetherSecurityOverview> => {
  const revision = await currentRevision(root);
  const ctx = scannerContext(root, profile);
  const scanners = (await describeScanners(ctx)).map(
    ({ binaryPath: _path, ...scanner }) => scanner,
  );
  const findings = listFindings(db, projectId);
  const runs = (
    db
      .prepare("SELECT * FROM scan_runs WHERE project_id = ? ORDER BY finished_at DESC LIMIT 60")
      .all(projectId) as unknown as Array<Record<string, unknown>>
  ).map((row): AetherScanRun => ({
    id: String(row.id),
    scanner: String(row.scanner),
    status: row.status as AetherScanRun["status"],
    revision: (row.revision as string | null) ?? null,
    findings: Number(row.findings),
    message: String(row.message),
    startedAt: String(row.started_at),
    finishedAt: String(row.finished_at),
  }));
  const states = new Map(
    (
      db
        .prepare(
          "SELECT control_id, status, note, revision FROM control_state WHERE project_id = ?",
        )
        .all(projectId) as unknown as Array<{
        control_id: string;
        status: string;
        note: string | null;
        revision: string | null;
      }>
    ).map((row) => [row.control_id, row]),
  );
  const controls = SECURITY_CONTROLS.map((control): AetherControlStatus => {
    const open = findings.filter(
      (finding) => finding.controlId === control.id && finding.status === "open",
    );
    const state = states.get(control.id);
    const cleanRun = runs.find(
      (run) =>
        run.status === "clean" &&
        SCANNERS.find((s) => s.id === run.scanner)?.controls.includes(control.id),
    );
    // Scanner output can fail a control; only a person reviewing evidence can verify one.
    const status: AetherControlStatus["status"] = open.some(
      (finding) => SEVERITY_ORDER[finding.severity] <= 2,
    )
      ? "failed"
      : ((state?.status as AetherControlStatus["status"] | undefined) ?? "unverified");
    return {
      id: control.id,
      name: control.name,
      description: control.description,
      status,
      openFindings: open.length,
      skills: [...control.skills],
      lastCheckedRevision: state?.revision ?? cleanRun?.revision ?? null,
      note:
        state?.note ??
        (cleanRun
          ? `${cleanRun.scanner} reported no issues at ${cleanRun.revision?.slice(0, 10) ?? "the working tree"}; review is still required.`
          : null),
    };
  });
  const blockers = [
    ...findings
      .filter((f) => f.status === "open" && (f.severity === "critical" || f.severity === "high"))
      .map((f) => `${f.severity}: ${f.title}`),
    ...controls.filter((c) => c.status === "failed").map((c) => `${c.id} ${c.name} failed`),
    ...(controls.filter((c) => c.status === "unverified").length > 0
      ? [`${controls.filter((c) => c.status === "unverified").length} controls are unverified`]
      : []),
  ];
  const stale = [...states.values()].some(
    (state) =>
      state.status === "verified" && state.revision !== null && state.revision !== revision,
  );
  return {
    revision,
    controls,
    scanners,
    findings,
    runs,
    releaseReadiness: {
      ready: blockers.length === 0 && !stale,
      blockers: blockers.slice(0, 40),
      stale,
    },
  };
};
