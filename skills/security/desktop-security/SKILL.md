---
name: desktop-security
description: Harden Electron and desktop apps: context isolation, no renderer Node access, validated IPC, navigation guards, CSP, safe secret storage and production debug lockdown. Use when editing main, preload or renderer code or window creation.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-02, SC-06, SC-07, SC-14, SC-20, SC-26"
  activation-keywords: "electron, browserwindow, ipcmain, ipcrenderer, preload, contextbridge, contextisolation, nodeintegration, webview, shell.openexternal, deep link protocol, auto update, asar"
  activation-paths: "**/electron/**, **/desktop/**, **/main/**, **/preload/**, **/*preload*, **/electron-builder*, **/forge.config.*"
  activation-dependencies: "electron, electron-builder, electron-forge, electron-updater, electron-store, keytar, tauri, @tauri-apps/api"
  permissions: "read"
---

# Desktop Security

In Electron, a renderer XSS can become native code execution on the user's machine. This skill hardens the process boundary: renderers are untrusted and sandboxed, the preload exposes a minimal typed API, the main process validates every IPC payload, navigation and new windows are restricted, secrets stay out of renderer bundles, and production builds disable debugging.

## When this skill activates

Activate when a task creates or edits `BrowserWindow` options, preload scripts, IPC handlers, `webview` tags, protocol handlers or deep links, auto-update code, `shell.openExternal` calls, local file access, secret storage, or packaging configuration. Also activate for Tauri or other desktop shells with analogous boundaries.

## Instructions

1. Create every window with secure defaults: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, and `enableBlinkFeatures` unset. Treat each deviation as a finding. Controls: SC-26.
2. Expose capabilities through `contextBridge.exposeInMainWorld` with narrow, purpose-specific functions. Never expose `ipcRenderer`, `require`, `fs`, `child_process` or generic `invoke(channel, ...args)` passthroughs.
3. Validate every IPC message in the main process with a schema (type, size, enum, path allowlist) and verify the sender (`event.senderFrame.url`/`webContents`) before acting. Controls: SC-06.
4. Constrain navigation: handle `will-navigate` and `setWindowOpenHandler` to deny or allowlist origins; load only trusted local or HTTPS content; never load remote content into a window that has a privileged preload.
5. `shell.openExternal` only with validated `https:` (or explicitly allowed) URLs; never pass renderer-supplied strings directly. Validate file paths against an allowed root before `fs` or `shell.openPath`.
6. Prevent renderer XSS: strict CSP on every window (`default-src 'self'`; no `unsafe-eval`), sanitize rendered markdown or HTML (DOMPurify), no `dangerouslySetInnerHTML` of untrusted content. Controls: SC-07, SC-14.
7. Keep secrets in the main process or the OS keychain (`safeStorage`, keytar); never ship server secrets in the renderer bundle or `asar`; remember `asar` is not encryption. Controls: SC-02.
8. Disable `webview` tags unless required; if used, enforce `will-attach-webview` restrictions.
9. Production lockdown: disable devtools and remote debugging flags (`--inspect`, `--remote-debugging-port`), remove verbose console logging of sensitive data, and gate dev menus behind a development check. Controls: SC-20.
10. Auto-update: serve updates over HTTPS, verify signatures (code signing, `electron-updater` publisher checks), never disable verification.
11. Custom protocol and deep links: parse and validate arguments as untrusted input; do not execute them.
12. Keep Electron and Chromium current (see dependency-security); renderer-reachable CVEs are high risk.

Technology notes:

- JS/TS/React/Node: the web layer is also a web app; apply frontend-security to it.
- Docker/VPS: when the desktop app hosts a server, bind to loopback by default and authenticate remote connections.
- MCP: agent tools reachable from the renderer must be authorized in the main process, not the renderer.
- Tauri: restrict the allowlist/capabilities to the commands used and validate command arguments in Rust.

## Verification

1. Grep window creation: `grep -rnE "(nodeIntegration|contextIsolation|sandbox|webSecurity|webviewTag|enableRemoteModule)" apps/ src/` and tabulate the value per window.
2. Run `semgrep --config auto --json --output semgrep-electron.json .`; review Electron rules (insecure `webPreferences`, `openExternal`).
3. If available, run `npx @doyensec/electronegativity -i . -o electronegativity.json` for Electron-specific checks and triage results.
4. IPC tests: send malformed, oversized, wrongly typed payloads and path traversal strings to each handler; assert rejection and no side effects. Add a test that an untrusted sender frame is refused.
5. Navigation tests: attempt `window.open`, `location = "https://evil.example"` and `file://` loads in a test window; assert denial.
6. Inspect the packaged app: `npx asar extract app.asar out/` then `gitleaks detect --no-git --source out -v --redact`; confirm devtools are disabled in the production config.
7. Capture the CSP header or `<meta>` for each window and attach it.
8. `npm audit --json` and `osv-scanner --format json -r .` for the Electron version and dependencies.

## Acceptance criteria

- [ ] All windows use contextIsolation, sandbox and no Node integration.
- [ ] The preload exposes only narrow typed functions.
- [ ] Every IPC handler validates payload and sender.
- [ ] Navigation, new windows and `openExternal` are allowlisted.
- [ ] A strict CSP is set for every window; untrusted HTML is sanitized.
- [ ] No secrets in renderer bundle or asar; devtools and remote debugging are off in production.
- [ ] Updates are fetched over HTTPS with signature verification.

## Evidence to record

- Table of `webPreferences` per window.
- IPC channel inventory with validators and sender checks.
- Negative IPC and navigation test results.
- CSP capture and packaged-artifact secret scan output (redacted).
- Controls addressed: SC-02, SC-06, SC-07, SC-14, SC-20, SC-26.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact anything extracted from `asar` or keychains.
- Never run active scanning or exploitation against hosts or app instances that are not explicitly authorized.
- Never set `nodeIntegration: true` or `contextIsolation: false` to "make it work".
- Never expose a generic IPC pipe or `ipcRenderer` to page content.
- Never load untrusted remote content into a privileged window.

## References

- Electron Security Checklist (official documentation); OWASP ASVS V5, V14
- OWASP Top 10 A03 Injection, A05 Security Misconfiguration; OWASP Desktop App Security Top 10
- CWE-79, CWE-94, CWE-20, CWE-489, CWE-798
- NIST SSDF SP 800-218 PW.7

These references guide engineering practice; following them does not constitute compliance or certification.
