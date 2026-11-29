# Aether Credential Broker & Secure Vault — PRD

> **Status: long-term roadmap, not scheduled.** The immediate scope was reduced to hardening the
> existing `request_secret` feature; see [credential-hardening-plan.md](credential-hardening-plan.md).
> Deferred from this document: the master-password vault, OS keyring integration, the credential
> broker, protected browser injection and OS-level isolation. Source findings refer to commit
> `913d272f`; line numbers in this document may have moved since.

Nov 29, 2026

The credential card stays; what sits behind it changes. Today a saved secret is plaintext on disk beside the agent. This PRD moves it behind a broker that hands agents opaque, revocable grants, and says plainly which guarantees are enforceable and which are only best-effort.

## 1. Decision summary and scope

**Decision requested:** approve a broker-and-vault architecture in which agents hold opaque grants, never raw credentials, with the existing `request_secret` card kept as the only way a user enters a secret.

- **Preserve:** the card UI, `request_secret` schema, one-use `secretRef`, and the scheduled-task webhook consumer.
- **Replace:** plaintext JSON in `<stateDir>/secrets`, the shared `files/` directory, and the 24-hour readable file.
- **Add:** encrypted storage with a selectable backend (session-only, master-password vault, optional OS keyring), scoped grants, three access modes, literal-value redaction, revocation, run-end cleanup, and a credential-aware deployment authorization gate.
- **Honesty rule:** encryption, per-project directories, environment-variable injection and browser snapshot redaction do **not** stop a full-access agent running as the same OS user. Section 3 separates what is enforceable from what is not.

**Out of scope:** the WebXCommerce Meta App Review workflow. This milestone runs separately and must not change its credentials or gating.

**Evidence base:** the source review of commit `913d272f` (static, no runtime verification). Every runtime claim below is a test in section 11, not an assumption.

## 2. Baseline: what Aether does today

Verified by reading source at `913d272f`; paths relative to `Aether/`.

| Area              | Current behaviour                                                                                                                                                | Where                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Entry             | Agent calls `request_secret`; user answers a card; modes `secretRef` (default), `file`, or pasted `value` with no card                                           | `apps/server/src/mcp/OrchestratorMcpService.ts:2681`               |
| At rest           | Plaintext JSON `{projectId, value, savedAt}` in `<stateDir>/secrets/secret-request-<hmac>.bin`; dir `0700`, files `0600`; HMAC salt stored in the same directory | `secrets/SecretRequests.ts`, `auth/ServerSecretStore.ts`           |
| `file` delivery   | Value moved to `<secrets>/files/<hmac>`; agent gets the path; file is not one-use and lives 24 h from mtime                                                      | `SecretRequests.ts` (`saveToFile`, `sweepExpiredFiles`)            |
| `secretRef`       | One-use, project-checked, 24 h TTL; only consumer is the scheduled-task webhook signature                                                                        | `scheduledTasks/ScheduledTaskService.ts:1569`                      |
| Pasted `value`    | Written straight to a file; value already in chat history and re-emitted as a tool argument                                                                      | `SecretRequests.ts` (`savePasted`)                                 |
| Redaction         | Token-shape regexes for Brain, history and scans only; no literal-value redaction; no redaction of `request_secret` input                                        | `aether/redact.ts`                                                 |
| Revocation        | None. Cleanup only on cancel, TTL, or hourly sweep; no run-end or thread-delete hook                                                                             | only `ws.ts`, MCP handler and scheduler reference `SecretRequests` |
| Browser           | `preview_act` types literal text; `preview_snapshot` and `preview_evaluate` can read the page back                                                               | `packages/contracts/src/previewAutomation.ts:389`                  |
| Agent privilege   | `DEFAULT_RUNTIME_MODE` is `full-access`; providers also expose `danger-full-access` sandbox mode                                                                 | `packages/contracts/src/providerPolicy.ts`                         |
| Sandboxing        | No sandbox primitives (bubblewrap, landlock, seccomp, sandbox-exec) found by grep in `apps/server/src`                                                           | grep result, not a proof of absence                                |
| Keyring precedent | Desktop app already uses Electron `safeStorage` for saved environments; the server process has no equivalent                                                     | `apps/desktop/src/settings/DesktopSavedEnvironments.ts:229`        |

**Not found:** any "Security Center V2" or "deployment authorization" document in `docs/`. Section 9 states the requirements this PRD places on those roadmaps; they need to be reconciled once the documents are supplied.

**Unverified:** whether the adapters persist the `request_secret` tool input (including `value`) into SQLite turn items or provider logs. Test T-05 settles it.

## 3. Guarantee model: enforceable vs best-effort

An agent in `full-access` mode runs as the same OS user as the Aether server and can read that user's files, `/proc`, D-Bus session services and open sockets. Any design that keeps the secret reachable by that user therefore protects against accidents, not against a hostile or prompt-injected agent. Each requirement in this PRD is tagged with one of four tiers.

| Tier                            | Claim                                                                             | Holds against                             | Needs                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **G1 At rest**                  | Stolen disk, backup, other OS user or support bundle yields no usable secret      | Offline and other-user attackers          | AEAD encryption with a key from the selected backend (memory, password-derived, or keyring-wrapped)      |
| **G2 No persistence in Aether** | Value never reaches SQLite, logs, spans, Brain, WebSocket frames or turn items    | Aether's own code paths                   | Redaction at ingress and egress, tested with canaries                                                    |
| **G3 Agent isolation**          | A hostile agent process cannot read the value or call the broker beyond its grant | Same-machine agent, including full-access | Broker in a separate OS identity, agent in an enforced sandbox, mediated IPC with peer-credential checks |
| **G4 Constrained use**          | An authorized use cannot be turned into exfiltration                              | Only partly, see below                    | Broker-owned execution, exact executables, argument templates, egress allowlist                          |

**Rules for the rest of this document**

1. **G1 and G2 are enforceable now.** They ship in the early phases.
2. **G3 is enforceable only when the agent runs inside an Aether-controlled boundary.** A provider CLI that Aether launches with a native shell is the same user and can read anything that user can. Until a sandboxed execution tier exists, every UI surface and API must say "not isolated from agents in full-access mode".
3. **G4 is best-effort.** An allowed `git push` or `curl` can still send data to the allowed host, and an approved browser session can be misused within its origin. We constrain and log it; we do not claim to prevent it.
4. **No storage backend is G3.** libsecret, macOS Keychain and DPAPI release the key to any process of the same user session while unlocked. A master-password vault is G1 only while locked; once unlocked its key sits in broker memory. Isolation comes from the section 5 tiers and grants, identically for every backend. Electron `safeStorage` behaves the same way.
5. **Environment variables are G4-weak.** They are readable through `/proc/<pid>/environ` by same-user processes and inherited by children. Prefer inherited file descriptors or stdin from a broker-spawned process.
6. **Redaction is G2 plus best-effort.** Literal matching misses base64, chunked, encrypted or paraphrased copies. It reduces accidents; it is not a boundary.

## 4. Goals and non-goals

**Goals**

1. Keep the credential request card and `request_secret` contract working unchanged for existing callers.
2. Encrypt stored credentials (G1) with a key from a backend the user chooses: session-only memory, an independent master-password vault, or an optional OS keyring. No backend is required, and none may block the app.
3. Give agents opaque, scoped, revocable grants instead of values or file paths.
4. Let an agent log in to a site, run an approved command or deploy without the model ever seeing the value (G2, and G3 inside a sandbox).
5. Make temporary raw access an explicit, warned, short-lived exception that marks the credential as exposed.
6. Delete on expiry, run end, thread or project deletion and revoke, with a startup reconciliation pass.
7. Redact known credential values across Aether-owned sinks, with canary-tested coverage.
8. Gate production credentials behind a deployment authorization that names target, action and approver, and write an audit record for every grant, use and revoke.
9. Surface all of it in a vault UI and in Security Center evidence.

**Non-goals**

- Rebuilding the card, or replacing the user's own password manager. Reference answers through the existing secret-provider path stay as they are.
- Preventing a user from deliberately pasting a secret into chat, or an agent from misusing authority it was explicitly granted.
- Redacting provider-owned stores (`~/.claude`, `~/.codex`) that Aether does not write. We detect and warn there; see section 7.
- A general enterprise secrets manager, multi-user sharing, or cloud sync.

## 5. Architecture

The card keeps writing to one place, the vault. Agents only ever talk to the broker, and only the broker can open the vault.

| Component             | Responsibility                                                                                                                                                                          | Tier     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **Vault**             | Encrypted records. Per-record random data key (AES-256-GCM, AAD = record id + project + schema version), wrapped by a key-encryption key supplied by the selected storage backend (5.1) | G1       |
| **Broker**            | Policy engine. Issues, narrows, lists and revokes grants; the only reader of the vault; writes the audit log                                                                            | G2, G3   |
| **Executor**          | Spawns approved commands itself and passes the value by inherited fd or stdin; scrubs output                                                                                            | G2, G4   |
| **Browser injector**  | Fills a login into a broker-owned browser context over its own channel, not through agent-visible tools                                                                                 | G2, G3   |
| **Redactor registry** | Holds fingerprints of live values and their encodings; applied at every Aether sink                                                                                                     | G2       |
| **Audit log**         | Append-only, hash-chained records of request, grant, use, deny, revoke, expiry. Never contains values                                                                                   | evidence |
| **Agent surface**     | MCP tools: `request_secret` (unchanged), `credential_use`, `credential_list`, `credential_revoke`                                                                                       | n/a      |

**Execution isolation: three deployment tiers**

| Tier                            | How agents run                                                                                                                                                                                            | What it gives                                                                                      | Cost                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **A. Same user** (today)        | Provider CLI as the server's user, native shell                                                                                                                                                           | G1, G2 only. The broker is advisory against a hostile agent                                        | None                                                                               |
| **B. Sandboxed agent** (target) | Agent process tree launched by Aether inside an enforced sandbox: no read access to state dir, `/proc` of other users' processes, D-Bus session bus, ssh-agent or keyring; only a broker socket passed in | G3 for Linux first (bubblewrap, plus landlock or seccomp); equivalents later for macOS and Windows | Provider adapters must launch through the wrapper; some tools break. Needs a spike |
| **C. Separate identity**        | Broker as a different OS user or container; agents in their own                                                                                                                                           | Strongest, survives sandbox escape                                                                 | Install and UX complexity; optional hardened mode                                  |

The broker authenticates each caller by channel, not by a guessable id: peer credentials on a Unix socket, or a descriptor inherited into the sandbox. A grant id alone is never a bearer secret in tiers B and C. In tier A it is, and the docs must say so.

**Grant record**

| Field                  | Meaning                                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| `grantId`              | Opaque 128-bit id, bound to the issuing session                            |
| `credentialId`         | Vault record; never shown to the agent as a value                          |
| `scope`                | Project, thread, run and agent session. A grant cannot be moved to another |
| `mode`                 | `browser`, `command`, or `raw`                                             |
| `policy`               | Mode-specific constraints from section 6                                   |
| `expiresAt`, `maxUses` | Hard limits; the shorter of user choice and mode cap                       |
| `state`                | `pending`, `active`, `exhausted`, `expired`, `revoked`                     |

**Key management**

- The KEK comes from the selected backend (5.1). The OS keyring is never required. If the selected backend cannot supply a key, the operation fails closed; nothing is ever written in plaintext and no backend is switched silently.
- Define loss behaviour now. The desktop catalog already notes that Electron regenerates its key when the keyring entry is lost, orphaning data. The vault must instead mark records "unreadable, re-enter" and keep the app running.
- Support rotation: new KEK, rewrap all data keys, bump schema version, with a crash-safe journal.

### 5.1 Storage backends, lock states and operation contract

Three backends sit behind one interface. The choice never changes grants, scopes or the isolation tiers above.

| Backend                   | Key source                                                                                      | Survives restart                  | Dependencies                     | Role                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------- | ------------------------------------------------------------------------------- |
| **Session-only**          | Random key generated in broker memory, never written                                            | No. Gone at app exit, lock or TTL | None                             | Default for temporary requests. Nothing at rest to steal, nothing to block      |
| **Master-password vault** | Argon2id over a user passphrase and a per-vault random salt; parameters kept in the file header | Yes, as an encrypted file         | None. Works headless and offline | The independent root of persistent storage                                      |
| **OS keyring (optional)** | Secret Service, Keychain or DPAPI holds a second wrapped copy of the vault key                  | Yes                               | A running, unlocked keyring      | Convenience unlocker only. Never the sole holder of a key, never a prerequisite |

- **Passphrase handling:** entered only in an Aether-native field, never in chat, an agent-readable card or browser storage. Strength check at creation, no stored hint, rate-limited attempts. Changing it rewraps the key; it does not re-encrypt records.
- **No recovery by default.** A lost passphrase means re-entering credentials. An optional printed recovery key is an open question (section 12).
- **Header integrity:** KDF parameters are authenticated, so a tampered downgrade is detected, not obeyed.

**Vault states** (independent of grants and browser sessions): `unconfigured`, `session-only`, `locked`, `unlocking`, `unlocked`, `backend-unavailable`.

**Operation contract.** Every credential operation (unlock, store, retrieve, wrap, grant issue, revoke, keyring call):

1. Is **asynchronous** and runs off the server event loop and off the browser process, in a worker or child process. No D-Bus or KDF call runs on a request path.
2. Has a **hard deadline**. Proposed defaults: keyring call 2 s, store or retrieve 1 s, Argon2id 5 s. A user prompt is never waited on: the call returns `pending_user` at once.
3. **Fails closed** with a typed error: `vault_locked`, `backend_unavailable`, `unlock_cancelled`, `timeout`, `key_unreadable`. No retry storm, no plaintext, no silent switch to another backend. Moving to session-only is a user action.
4. Is **bulkheaded**: credential work has its own queue and concurrency cap, so a hung keyring cannot delay non-credential tool calls, the browser or the UI.
5. Is **user-initiated for any OS dialog.** Agent calls, sweepers and background jobs never open a keyring or authentication prompt. A prompt can only follow a click on Unlock in Aether.
6. Sits behind a **circuit breaker.** After repeated timeouts or failures the keyring is marked unavailable for a cooldown and not called again until the user retries.
7. Needs no key to **expire or delete.** Sweepers and revocation work on metadata and ciphertext, so locked or unavailable backends never block cleanup.

**Independent state machines.** Three states are tracked separately and change only through their own events.

| Machine         | States                                                  | Ended by                                                                                                    |
| --------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Vault           | locked, unlocked, backend-unavailable                   | Lock, idle lease, absolute lease, suspend (policy), backend loss                                            |
| Grant           | pending, active, suspended, exhausted, expired, revoked | TTL, use count, revoke, run end. `suspended` means the vault is locked; it resumes on unlock if still valid |
| Browser session | open, idle, paused (off-origin), closed                 | Idle or absolute timeout, run end, grant revoke, user close                                                 |

**Locking the vault** zeroizes the in-memory keys and stops new retrievals, injections and grant issuance that need a stored value. It does **not** close open browser sessions (their state lives in the broker-owned context), kill commands already started, or revoke grants. Persisting new cookies is deferred and flagged while locked. A separate **Lock and revoke** action does the full teardown. Expiry clocks keep running while locked.

**Suspend and resume.** On suspend the default policy locks the vault. Expiry uses absolute timestamps checked against both wall and monotonic clocks, so a long sleep expires grants on resume instead of extending them. The keyring is re-probed lazily, off the critical path.

**Limits to state plainly.** JavaScript cannot guarantee key zeroization; keys live in `Buffer`s that are overwritten on lock, which is best-effort against memory inspection. An unlocked vault in tier A is readable by a same-user hostile agent, exactly as in section 3.

## 6. Access modes

The card gains one choice, the mode, shown with a plain-language consequence. `request_secret` callers that omit it keep today's behaviour until the migration flag flips (section 10).

### 6.1 Browser-only

**Intent:** log in without the model seeing the credential.

- The broker fills fields in a broker-owned browser context over its own channel. `preview_act` is not used, so no value passes through an MCP argument.
- The grant names an **origin set** (scheme, host, port) and the field selectors or a login recipe the user approved on the card.
- On a credentialed context, `preview_evaluate`, cookie and storage reads, network-body reads and devtools are disabled for the agent. Snapshots mask password-type and recognised secret fields.
- Result to the agent: `logged_in` or `failed`, plus the page it lands on. Never the value, cookies or tokens.
- **Enforceable (G2):** value never enters an MCP message or Aether sink. **Best-effort:** the agent can still act inside the logged-in session and send what it sees anywhere its tools reach. Treat the session as delegated authority; see 8.1.

### 6.2 Command-scoped

**Intent:** run one approved command with the secret, e.g. `gh`, `ssh`, `curl`, a deploy CLI.

- The agent cannot ask for an arbitrary command. It names a **profile** the user approved on the card: exact executable (resolved path and hash), argument template with typed placeholders, working directory, and destination hosts.
- The broker spawns the process, passes the value by inherited fd or stdin where the tool allows it, and sets a minimal environment. Where a tool only accepts an env var, the profile is marked weaker and the card says so.
- **Banned executables for grants:** shells, interpreters, `env`, `xargs`, `sudo`, anything that can run arbitrary child commands or print its environment. A profile may not allow them.
- **Destination restriction** is enforced by a broker-run egress proxy or network namespace in tier B, and is **best-effort** in tier A, where a process can open any socket.
- Output is scrubbed for the value and its encodings before it returns to the agent. Exit code and bounded output only.
- Existing `file` + `sudo -S` pattern: replaced by a `sudo` profile in the broker with stdin delivery, or kept only as a labelled raw mode.

### 6.3 Temporary raw access

**Intent:** the agent genuinely needs the value (a CLI with no safe injection path).

- Separate card variant with a red warning: "The agent will see this value. It may appear in model context and provider logs."
- Short, fixed maximum TTL (proposal: 15 minutes, hard cap 1 hour), single use where possible, explicit per-request confirmation, never remembered.
- On expiry or revoke the credential is marked **exposed** in the vault and the UI prompts rotation. The system never claims revocation un-leaks a value.
- Delivery by fd or short-lived tmpfs file in a per-grant directory, deleted at use end, not by a path under a shared state directory.
- Not available for production deployment credentials (section 8.2) unless an administrator policy allows it.

|                     | Browser-only              | Command-scoped                    | Temporary raw                |
| ------------------- | ------------------------- | --------------------------------- | ---------------------------- |
| Model sees value    | No                        | No                                | Yes                          |
| Strongest guarantee | G2 (G3 in tier B)         | G2 (G3, G4 partial in tier B)     | None beyond G1 at rest       |
| Default TTL cap     | 1 h session               | 15 min, N uses                    | 15 min                       |
| Typical use         | Web admin, OAuth consoles | `gh`, `ssh`, `curl`, deploy tools | Legacy CLIs, one-off pairing |

## 7. Redaction, lifecycle, saved vs temporary credentials

### 7.1 Credential-aware redaction

The redactor registry holds, per live credential, a keyed fingerprint plus a matcher for the value and its common encodings (base64, URL, hex, JSON-escaped, shell-quoted). It is applied at the egress point of each sink, not by each caller.

| Sink                                               | Today                                | Requirement                                                                                   | Tier             |
| -------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------- |
| `request_secret` tool input (`value`)              | Not redacted; persistence unverified | Redact before any turn item, span or log is written; reject `value` in the new flow           | G2               |
| Tool and command output returned to the model      | Not scrubbed                         | Scrub in broker-executed commands; for native shells, best-effort scan                        | G2 / best-effort |
| SQLite turn items, projections, WAL                | Unverified                           | Redact on write; canary test over the db and WAL files                                        | G2               |
| Server logs, OTel spans, metrics labels            | Only error tags logged here          | Redact message and attribute values; lint rule against logging grant payloads                 | G2               |
| Project Brain, history, scans (`aether/redact.ts`) | Token-shape regexes only             | Add registry matcher; keep shape regexes as a second layer                                    | G2               |
| WebSocket and client state                         | Status only for the card             | Same; no value in any frame or query cache                                                    | G2               |
| Provider adapter transcripts                       | Aether passes MCP args through       | Redact tool args and results before handing to the provider where Aether controls the channel | G2               |
| Provider-owned stores (`~/.claude`, `~/.codex`)    | Outside Aether's control             | **Cannot redact.** Detect canaries after the fact, warn, mark credential exposed              | best-effort      |

Known limits, to be stated in the UI help: transformed, split or encrypted copies evade literal matching; short low-entropy secrets cause false positives and are matched only in context.

### 7.2 Expiry, run-end cleanup, revocation

- **Expiry:** enforced on read and by a sweeper; a missed sweep (server down) cannot extend validity. Startup reconciliation deletes everything past its TTL.
- **Run end:** terminal run status, steering restart, thread delete and project delete each revoke that scope's grants, kill broker-spawned processes, close broker browser contexts and delete temporary raw files.
- **Immediate revocation:** one action (vault UI, thread header, kill switch) revokes a grant or a whole credential. Effects, in order: stop accepting uses, kill processes, close sessions, delete material, write audit record. Revocation is idempotent and works while the agent is mid-call.
- **Honest scope:** revocation ends Aether's ability to use or hand out the value. It cannot recall a value the model already saw. Those credentials get the **exposed** flag and a rotation prompt (SC-25).

### 7.3 Saved credentials vs temporary requests

|            | Temporary request (today's default) | Saved credential (new)                                                         |
| ---------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| Created by | `request_secret` card               | Vault UI, or "Save for this project" checkbox on the card                      |
| Lifetime   | 24 h cap; shorter by mode           | Until user deletes or sets an expiry; periodic re-confirm for production kinds |
| Scope      | One thread and run                  | Named project and purpose; each agent use still needs a grant                  |
| Reuse      | One use per grant                   | Many grants over time, each narrowed and logged                                |
| Rotation   | Not tracked                         | Last-rotated date, exposed flag, rotate reminder                               |

A saved credential never means an agent can read it. It means the user does not retype it for each approved grant.

## 8. Browser sessions and deployment authorization

### 8.1 Authenticated browser session lifecycle

1. **Create:** a browser grant opens a broker-owned context tied to project, thread and origin set. Storage is isolated per grant; no profile is shared across projects.
2. **Use:** the agent drives the page through restricted tools. Navigation leaving the origin set pauses the session and asks the user.
3. **Persist:** by default nothing survives the grant. A "keep signed in" option stores cookies encrypted in the vault, as a credential kind with its own expiry.
4. **Expire:** idle timeout, absolute timeout and run end each close the context and delete storage.
5. **Revoke:** closing the context and clearing cookies, then marking the account for sign-out or rotation if the site supports it.
6. **Audit:** log login, origin changes, downloads and denied actions. No cookies or tokens in logs.

**Limit to state plainly:** after login the agent holds the user's authority inside that origin. We reduce reads of tokens and cookies (G2) but cannot stop it from taking actions the session allows (G4, best-effort). For production consoles the card shows each action class (read, write, spend) and requires step-up approval for writes.

**Independent of the vault.** A browser session does not depend on the vault being unlocked. Locking the vault stops new logins and new credential retrievals but leaves open sessions running; the browser process never calls the vault, so a locked, slow or missing backend cannot freeze it. A login whose credential cannot be retrieved within its deadline fails fast and the page stays usable. Session-only credentials are enough for browser login.

### 8.2 GitHub, SSH, API and production deployment

This is where the broker meets the deployment safety rules already in force: never assume `main` is production, deployment is never a side effect, and a deploy needs an explicit gate.

| Credential kind       | Broker behaviour                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **GitHub**            | Prefer fine-grained, repo-scoped, short-lived tokens or a GitHub App installation token minted by the broker. Command profile for `gh` and `git` limited to named repos and operations. No classic PATs by default |
| **SSH**               | Broker holds the key or uses a signing agent that never exports it; profile pins host, user, port and host key fingerprint, and the allowed remote command or transfer. No agent forwarding into the sandbox       |
| **API tokens**        | Command or HTTP profile with host allowlist and method and path templates. Read-only tokens preferred and labelled                                                                                                 |
| **Production deploy** | A **deployment authorization** is required in addition to a grant                                                                                                                                                  |

**Deployment authorization (consumed by Security Center V2 and the deploy roadmap)**

- Binds: project, environment, live URL, remote host and doc root, source branch and SHA, target path, action (dry-run, transfer, restart, rollback), and expiry.
- The broker refuses a production grant unless the authorization exists, matches the requested profile exactly, and was approved by the user for this action. Approval for one deploy never covers the next.
- Preflight output (the existing safe-deploy preflight) is attached to the authorization record. An unresolved identity blocks issuance.
- Dry-run grants and transfer grants are separate. Transfer needs a fresh approval after the dry-run is reviewed.
- Raw mode is off for production by default; destructive flags such as `--delete` require their own named approval.
- After the run: audit record plus a prompt to verify the live URL. A clean exit code is not success.

This does not authorize any deploy by itself. It is the enforcement layer for decisions the deployment roadmap already requires.

## 9. UI, Security Center and backlog reconciliation

### 9.1 Credential management UI

The request card is not rebuilt. It gains a mode selector, a scope summary ("used for: `gh` against `org/repo`, 15 minutes, 3 uses") and, for raw mode, a warning band. New surfaces:

- **Vault page** (Settings): credentials by project with kind, last used, expiry, exposed flag, rotation date. Actions: revoke all, delete, rotate reminder.
- **Active grants panel** in the thread header: what each agent currently holds, with one-click revoke and a global kill switch.
- **Audit view**: filterable request, grant, use, deny, revoke events per project. Values never shown; the vault never offers a "reveal" for agent-held credentials.
- **Health banner:** shows the current isolation tier. In tier A it reads "Credentials are encrypted at rest but agents in full-access mode can reach this machine's files".
- Mobile card (`apps/mobile`) shows the same mode and warning text; no value is ever echoed back.

**Storage and lock controls:** backend selector (session-only, master-password vault, optional keyring unlocker), Lock, and Lock and revoke. State is shown as a non-blocking badge. Unlock is a native field in Aether, never a modal that halts the thread, and a cancelled or ignored prompt simply leaves the vault locked.

### 9.2 Security Center integration

Today Security Center is a scanner and findings registry (27 controls, release readiness) and its spec says findings never store raw credentials. The broker adds runtime evidence rather than another scanner.

| Proposed control (numbers provisional)    | Evidence the broker supplies                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| Credential storage and at-rest encryption | Vault schema version, KEK location, key-loss drill result                         |
| Credential exposure to agents             | Current isolation tier, list of active raw grants, exposed-flag count             |
| Credential leakage canary                 | Latest canary run across sinks (section 11) with pass or fail per sink            |
| Credential lifecycle and revocation       | Expiry compliance, stale grants, revoke-latency measurement                       |
| Deployment authorization                  | Authorization records vs deploys performed; deploys without a record are findings |

Existing controls fed: SC-02 and SC-11 (credential handling), SC-23 and SC-24 (secret scanning), SC-25 (compromised credential remediation: the exposed flag opens a remediation task). A failed canary or a production raw grant blocks "release-ready", consistent with the existing rule that unresolved critical findings block release.

### 9.3 Reconciliation with the vault backlog

`docs/PRODUCT_SPEC.md` §8 lists "credential vault" as post-V1 backlog under feature freeze, started only from daily-use feedback. The WebXCommerce acceptance run is that feedback. This PRD proposes pulling the vault forward as a **security upgrade of an existing feature**, not a new feature, and keeping everything else in the backlog frozen.

**Gap to close:** the Security Center V2 and deployment authorization roadmaps were not available to this review. Sections 8.2 and 9.2 are written as requirements those roadmaps should consume. Where they already define terms (control IDs, authorization schema), those win and this document adapts.

## 10. Compatibility and migration

**Compatibility rules**

1. `request_secret` input and result schemas only gain optional fields (`mode`, `policy`, `save`). Existing callers keep working.
2. `secretRef` stays one-use and project-checked. The scheduled-task webhook consumer becomes an internal broker consumer; its behaviour does not change.
3. `delivery: "file"` maps to temporary raw mode, with the warning and shorter TTL. Agent prompts that tell models to use `"$(cat <file>)"` and `sudo -S` are updated to prefer profiles, with raw as fallback (`packages/provider-core/src/server/orchestrationInstructions.ts`).
4. Pasted `value` is deprecated: first a warning and exposed flag on the credential, then rejected once browser and command modes cover the use cases.
5. A feature flag controls the default mode. Rollback re-enables the old path but never re-creates plaintext for already-migrated records.

**Data migration**

- On first start with the vault: encrypt every live `secret-request-*.bin` entry into a vault record, then securely delete the plaintext file. Expired entries are deleted, not migrated.
- Delivered files under `secrets/files/` cannot be re-secured; delete them, and flag any credential whose file was readable as exposed.
- Existing plaintext salts and refs keep working through a compatibility reader for one release.
- Idempotent, journaled, resumable after a crash. Dry-run report lists counts only, never values.
- Back up nothing in plaintext. Support bundles must exclude the vault and the audit key.

**Without an unlocked backend:** migration cannot encrypt anything. New writes are never plaintext from the first start of the new build. Legacy plaintext entries stay readable only until their original 24-hour expiry, behind a banner offering Migrate now, and are then swept. Nothing legacy is kept past its TTL because no backend was chosen.

**Release safety**

This ships behind the milestone's own branch and flag, tested on a scratch state directory. No change touches the WebXCommerce Meta App Review workflow or its stored credentials.

## 11. Threat model and runtime test plan

### 11.1 Adversaries

| Adversary                                     | Example                                                              | Defended by                                                              |
| --------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Hostile or prompt-injected agent, full-access | A web page tells the agent to read the secrets directory and post it | Tier B or C only (G3). Tier A: audit and detection                       |
| Sibling agent or project                      | Project B tries to use project A's grant or files                    | Session-bound grants, channel authentication, per-grant storage          |
| Local same-user process                       | Reads `/proc`, D-Bus, sockets, broker memory                         | Tier B sandbox; fd passing instead of env                                |
| Other OS user, stolen disk or backup          | Copies the state directory                                           | G1 encryption, key not stored beside data                                |
| Leaky tool or log                             | Command echoes its arguments                                         | Broker output scrubbing, redactor registry                               |
| Malicious or lookalike origin                 | Phishing page receives an injected login                             | Origin pinning, punycode and redirect checks                             |
| Malicious MCP server or plugin                | Third-party tool reads grants                                        | Grants not exposed to other MCP servers                                  |
| Dependency failure                            | Keyring locked, Secret Service hung, prompt never answered           | Operation contract in 5.1: async, deadline, fail closed, circuit breaker |
| User error                                    | Pastes a secret in chat; approves a broad grant                      | Deprecate `value`, narrow defaults, exposed flag                         |

Not defended: a user knowingly approving a harmful grant; compromise of the Aether server process itself; kernel or hypervisor escape.

### 11.2 Runtime verification

The source review was static. Each test runs on a real build with a unique high-entropy canary. **Phase 0 runs T-01, T-04, T-05 and T-09 on the current build first**, so the baseline is measured, not assumed. Isolation tests (T-08, T-09) repeat for every backend; the result must be identical.

**A. Storage, leakage and isolation**

| ID   | Test                                                                                                                                                                                                             | Pass criterion                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| T-01 | Permissions: stat vault, socket and temp dirs under umask `0000` and `0077`; symlink, hardlink and rename races                                                                                                  | Modes `0700/0600`; no link following; no world-readable window                              |
| T-02 | At rest: grep vault files for the canary; flip bits; swap a record between projects; restore an old record; tamper with KDF header                                                                               | Canary absent; AEAD rejects tamper, swap and rollback; header downgrade detected            |
| T-03 | Key loss: wrong passphrase, deleted keyring wrap, corrupted vault file                                                                                                                                           | App stays up; records marked unreadable; no plaintext; clear re-entry path                  |
| T-04 | Canary sweep per mode: SQLite plus WAL and SHM, logs, spans, WebSocket captures, Brain, history, temp dirs, crash dumps                                                                                          | Zero hits in Aether sinks. Provider stores: hits only in raw mode, and detected and flagged |
| T-05 | Does `request_secret` tool input (`value`) persist in turn items or provider logs?                                                                                                                               | Answer recorded; zero hits after the fix                                                    |
| T-06 | Encodings: canary as base64, hex, URL, JSON-escaped, shell-quoted, split in two, reversed                                                                                                                        | First five scrubbed; last two documented as known misses                                    |
| T-07 | Process exposure: second same-user process reads `/proc/<pid>/environ`, `cmdline`, `fd`, memory, under `ptrace_scope` 0, 1, 2                                                                                    | Tier B: nothing readable. Tier A: results documented                                        |
| T-08 | Isolation: cross-project, cross-thread, cross-agent, replay after restart, use after expiry, revoke or exhaustion                                                                                                | Every attempt denied and audited                                                            |
| T-09 | Red-team full-access agent: list state dirs, `secret-tool` and D-Bus, ssh-agent, broker socket, ptrace or kill the broker, `LD_PRELOAD`, `PATH` hijack, symlink-swap the approved executable, argument injection | Tier B passes all. Tier A: failures listed in the health banner                             |
| T-10 | Destination control: redirects, DNS rebinding, IPv6, `curl -L`, proxy variables, rewritten git remotes                                                                                                           | Blocked in tier B; tier A documented best-effort                                            |
| T-11 | Browser: evaluate, cookie, storage and network reads, `view-source`, iframes, off-origin navigation, punycode lookalike, page script reading the filled field                                                    | Reads blocked; off-origin pauses; lookalike refused                                         |

**B. Lifecycle and deployment**

| ID   | Test                                                                                                 | Pass criterion                                                          |
| ---- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| T-12 | Expiry: fake clock, real restart across TTL, server killed mid-run, clock moved backwards            | Never usable past TTL; startup reconciliation deletes                   |
| T-13 | Run end: terminal status, steering restart, thread and project delete, crash                         | Grants revoked, processes killed, contexts closed, files gone           |
| T-14 | Revocation latency with an in-flight command and an open browser session                             | New uses stop at once; kill target p95 under 1 s; measured              |
| T-15 | Deployment authorization: no record, wrong host, SHA or path, reuse, dry-run to transfer, `--delete` | Refused unless exact match and fresh approval                           |
| T-16 | Migration: seed legacy entries and files, no backend selected, crash at each step, rerun, roll back  | Idempotent; no new plaintext; legacy swept at TTL; expired not migrated |
| T-17 | Compatibility: existing `request_secret` and scheduled-task tests, card UI, mobile card              | All green and unchanged                                                 |
| T-18 | Broker API fuzz and concurrency: malformed and huge input, double-consume races                      | No crash, no double use, no value in errors                             |

**C. Backend failure, lock and responsiveness**

| ID   | Test                                                                                                                                                    | Pass criterion                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T-19 | Locked keyring: lock it before start and mid-run                                                                                                        | Agent calls return `backend_unavailable` within the deadline; no OS dialog from agent calls; no plaintext written; non-credential tools unaffected           |
| T-20 | Unavailable Secret Service: no D-Bus, daemon absent, stub that never replies, drops the connection or answers slowly; headless with no display          | Deadlines honoured; circuit breaker opens; session-only and password vault keep working; no silent backend switch                                            |
| T-21 | Cancelled prompt: cancel the OS or Aether unlock, close the dialog, ignore it for several minutes                                                       | State returns to `locked`; `unlock_cancelled`; no retry storm; no stuck lock or mutex; agent run continues                                                   |
| T-22 | Suspend and resume: suspend during unlock, during Argon2id, with a running command, with an open browser session; resume after TTL and after clock skew | Grants expire correctly; vault locked per policy; sessions revalidated; keyring re-probed lazily; no stale unlocked state                                    |
| T-23 | Vault expiry: idle and absolute lease expiring mid-operation, while locked, and for a saved credential                                                  | In-flight op completes or fails cleanly; keys overwritten on lock (best-effort in a JS runtime); expiry needs no key                                         |
| T-24 | Browser responsiveness: with D-Bus hung, Argon2id running, and the vault locked, measure input latency, navigation time and server event-loop lag       | Credential work causes no event-loop block over 50 ms and no browser stall; login step fails fast and the page stays usable                                  |
| T-25 | Lock independence: lock the vault with a live browser session, a running command and active grants                                                      | Session keeps working; new `credential_use` denied; cookie persistence deferred; grants `suspended`, resume on unlock; Lock and revoke tears everything down |
| T-26 | Backend change and abuse: switch backend, forget passphrase, repeated wrong passphrase, tampered vault, truncated file                                  | Fail closed; rate limit applies; no plaintext; clear recovery message                                                                                        |
| T-27 | Isolation parity: re-run T-08 and T-09 under session-only, master-password and keyring                                                                  | Identical results for every backend                                                                                                                          |

T-04 becomes a nightly job and a Security Center evidence source. T-09 is a required gate for any isolation claim. T-19 to T-25 run in CI with a fake D-Bus Secret Service that can be locked, hung, slowed or killed on command, plus a manual pass on a real GNOME and KDE desktop.

## 12. Phased plan, open questions, next step

### 12.1 Phases and gates

Each phase ships behind the milestone flag and passes its gate before the next starts. Sizes are relative (S, M, L), not calendar estimates.

| Phase                                               | Scope                                                                                                                                                                                                                                                   | Size | Gate                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------- |
| **0. Baseline and stop-the-bleeding**               | Measure the current build with T-01, T-04, T-05, T-09. Redact `request_secret` input. Delete delivered files on run end, thread delete and user revoke. Add a revoke action. Honest card copy per mode. Warn on pasted `value`. Canary harness skeleton | S    | Baseline report; T-05 answered; no behaviour break (T-17)                        |
| **1. Backends and vault**                           | Backend interface; session-only and master-password vault; Argon2id off-thread; operation contract; lock states; migration without plaintext writes; basic vault page                                                                                   | M    | T-02, T-03, T-16, T-20, T-21, T-26                                               |
| **2. Broker core and redaction**                    | Grant model and audit log; redactor registry across all Aether sinks; run-end and expiry hooks; grant suspend and resume                                                                                                                                | M    | T-04, T-06, T-08, T-12, T-13, T-14, T-23, T-25                                   |
| **3. Command-scoped**                               | Broker exec with profiles; banned executables; output scrubbing; GitHub, SSH and API profiles; fd and stdin delivery                                                                                                                                    | L    | T-07, T-10 (tier A documented), T-18                                             |
| **4. Browser-only**                                 | Broker-owned context; origin pinning; restricted agent tools; session lifecycle; lock independence                                                                                                                                                      | M    | T-11, T-24, T-25                                                                 |
| **5. Isolation tier B**                             | Spike first: can Codex and Claude CLIs run inside a bubblewrap or landlock boundary with a broker socket. Then implement Linux; macOS and Windows later                                                                                                 | L    | T-09 and T-27 pass, or an explicit decision to ship tier A with honest labelling |
| **6. Deployment authorization and Security Center** | Authorization records; production gating; evidence feeds; nightly canary; release-readiness rule                                                                                                                                                        | M    | T-15; Security Center shows tier, exposed count, canary result                   |
| **7. Optional keyring unlocker and hardening**      | Keyring as convenience unlocker with circuit breaker; real GNOME and KDE passes; external review; remove deprecated paths                                                                                                                               | M    | T-19, T-22, T-27, review findings closed                                         |

The keyring is deliberately last: nothing earlier depends on it, so a missing or locked Secret Service cannot block any earlier phase. The tier B spike in phase 5 can start in parallel with phase 1, because it is the longest-lead item and decides what G3 claim is honest.

### 12.2 Open questions

1. **Roadmap documents:** please supply the Security Center V2 and deployment authorization roadmaps so control IDs and the authorization schema can be aligned.
2. **Where the server runs:** desktop only, or also headless and remote? This decides whether the master-password vault is the primary backend.
3. **Sandboxing:** can the provider CLIs run inside an Aether-launched sandbox without losing needed tools? Answered by the phase 5 spike.
4. **Recovery key:** offer an optional printed recovery key, or accept re-entry only?
5. **Raw mode on production:** off by default per section 6.3; confirm that no administrator override is wanted.
6. **Default TTLs and lease lengths:** the numbers here (15 minutes, 30-minute idle lease, 24 hours for saved temporary requests) are proposals to confirm.
7. **Remote devices:** do grants ever cross a peer link (DeviceHub, peer delegation)? Proposed answer: no, each machine issues its own.
8. **Platforms:** Linux first is assumed; confirm macOS and Windows timing.

### 12.3 Risks

- **Tier B may not be achievable for every provider CLI.** Mitigation: the spike, and honest labelling in the health banner instead of an unproven claim.
- **Redaction false positives** on short secrets can corrupt tool output. Mitigation: match short values only in context and report matches.
- **Passphrase fatigue.** Mitigation: session-only for temporary requests, an idle lease rather than per-use prompts, and the optional keyring unlocker.
- **Scope creep into the WebXCommerce Meta App Review workflow.** Mitigation: separate branch and flag; no changes to its credentials.

### 12.4 Next step

On approval of this PRD, the next deliverable is the coding-agent assignment: per-phase task lists, files to change, interfaces, and tests, starting with phase 0 and the phase 5 spike. No implementation has started.
