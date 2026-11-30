// @effect-diagnostics nodeBuiltinImport:off -- spec resolution reads the account database and PATH directly.
/**
 * One shared registration of the OpenCode Browse relay (`browse mcp`) for every provider.
 * `browse` keeps its relay token and extension pairing under `$HOME`; a session with another HOME
 * gets 401 from the real relay. So HOME comes from the account database, never the session.
 */
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export const BROWSE_MCP_SERVER_NAME = "browse";
/** Env that relocates browse state; only trusted when it already belongs to the host user. */
const RELOCATING_ENV = [
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "OPENCODE_BROWSER_HOME",
] as const;
/** What a spawned browse process may inherit; credentials of other tools stay out. */
const PASSTHROUGH_ENV = [
  "PATH",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "TMPDIR",
  "XDG_RUNTIME_DIR",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "DBUS_SESSION_BUS_ADDRESS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "OPENCODE_BROWSER_PORT",
  "OPENCODE_BROWSER_AUTO_UPDATE",
] as const;

/** The invoking user's real home, from the account database; `$HOME` is whatever launched us. */
export function resolveHostHome(): string {
  try {
    const home = NodeOS.userInfo().homedir;
    if (home) return home;
  } catch {
    // userInfo throws when the uid has no passwd entry (some containers).
  }
  return NodeOS.homedir();
}

const isUnder = (child: string, parent: string): boolean => {
  const rel = NodePath.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !NodePath.isAbsolute(rel));
};

export interface BrowseSpawnSpec {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: Readonly<Record<string, string>>;
}

/**
 * The environment every browse process runs with. `HOME` is pinned to the host home; relocation
 * variables survive only when they already point inside it, so a profile-home override from a
 * provider session can never repoint the relay state.
 */
export function browseEnvironment(
  base: NodeJS.ProcessEnv,
  hostHome: string = resolveHostHome(),
): Record<string, string> {
  const env: Record<string, string> = { HOME: hostHome };
  for (const key of PASSTHROUGH_ENV) {
    const value = base[key];
    if (value !== undefined && value !== "") env[key] = value;
  }
  for (const key of RELOCATING_ENV) {
    const value = base[key];
    if (value && NodePath.isAbsolute(value) && isUnder(value, hostHome)) env[key] = value;
  }
  return env;
}

const isExecutableFile = (path: string): boolean => {
  try {
    NodeFS.accessSync(path, NodeFS.constants.X_OK);
    return NodeFS.statSync(path).isFile();
  } catch {
    return false;
  }
};

/** Explicit override, then PATH, then the installer's per-user locations under the host home. */
export function locateBrowseBinary(
  base: NodeJS.ProcessEnv = process.env,
  hostHome: string = resolveHostHome(),
): string | null {
  const override = base.AETHER_BROWSE_BIN?.trim();
  if (override) return isExecutableFile(override) ? override : null;
  const candidates = [
    ...(base.PATH ?? "")
      .split(NodePath.delimiter)
      .filter(Boolean)
      .map((dir) => NodePath.join(dir, "browse")),
    NodePath.join(hostHome, ".local", "bin", "browse"),
    NodePath.join(hostHome, "bin", "browse"),
  ];
  // `/usr/bin/browse` is xdg-open on Debian; the real binary prints its own banner on `version`.
  return (
    candidates.find((candidate) => isExecutableFile(candidate) && !isXdgOpen(candidate)) ?? null
  );
}

const isXdgOpen = (path: string): boolean => {
  try {
    return NodePath.basename(NodeFS.realpathSync(path)) === "xdg-open";
  } catch {
    return false;
  }
};

/** The one MCP stdio registration all providers share, or null when browse is not installed. */
export function browseMcpSpec(
  base: NodeJS.ProcessEnv = process.env,
  hostHome: string = resolveHostHome(),
): BrowseSpawnSpec | null {
  const command = locateBrowseBinary(base, hostHome);
  if (command === null) return null;
  return { command, args: ["mcp"], env: browseEnvironment(base, hostHome) };
}
