# Credential request hardening: immediate plan

Scope of branch `feat/credential-hardening`. It hardens the existing `request_secret` card and
adds nothing else. The long-term design is [credential-broker-prd.md](credential-broker-prd.md).

## Decisions

- **Default lifetime is 4 hours**, down from 24. `request_secret` takes `ttlMinutes` (1 to 1440) and
  `lifetime: "run"`. Without `lifetime`, a value outlives the turn that asked for it, so multi-turn
  work keeps working. With `lifetime: "run"`, it is deleted when that run ends. Either way it is
  deleted on revoke, expiry and thread deletion. Entries saved before this change keep their 24 hours.
- **Revoked is an optional flag, not a new `secretStatus`.** An older web or mobile build fails to
  decode a card whose `secretStatus` is an unknown literal (shown by `packages/contracts/src/secretRequestWire.test.ts`),
  while unknown optional keys are ignored. Older clients show a revoked card as saved.
- **Revoke is a new answer variant** (`{ type: "revoke" }`) on the existing `secrets.answerRequest`
  RPC, so it reuses the RPC, authorization scopes and client command already used to answer a card.
- **Literal redaction is a small process-global registry** (`secrets/secretLiterals.ts`) consulted by
  the existing `aether/redact.ts`, so Project Brain, history and scans pick it up with no call-site change.
- **Session-only encryption is deferred.** It cannot cover file delivery, which must be plaintext.

## What changed

| Item                        | Change                                                                                                                                                                                         | Where                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Pasted `value` never stored | Withheld from the tool input before any item or event exists, at the Claude and Codex adapters, and again at the one append point all agent events share                                       | `secrets/withholdSecretToolInput.ts`, `secrets/withoutSecretValues.ts`, `orchestration-v2/EventStore.ts`, both adapters |
| Registered secrets redacted | Values handed to the server are redacted (raw, base64, base64url, URL-encoded) from every event before it is stored, and from Brain, history and scans                                         | `secrets/secretLiterals.ts`, `aether/redact.ts`, `EventStore.ts`                                                        |
| Cleanup                     | Files live under `files/<thread>/` and run-scoped ones under `files/<thread>/run-<run>/`. A one-minute sweep removes expired values, deleted threads' values and ended runs' run-scoped values | `secrets/SecretRequests.ts`                                                                                             |
| Revoke                      | Deletes the stored value and files, then records the card as revoked. Idempotent. Web and mobile show a Revoke button on a saved card                                                          | `SecretRequests.ts`, `Orchestrator.ts`, both `SecretRequestCard.tsx`                                                    |
| Expiry                      | Stored with each value. A file's mtime holds its expiry                                                                                                                                        | `SecretRequests.ts`                                                                                                     |
| Honest copy                 | "Saved securely and kept private" and "Stored securely" are gone. The card now says the value is unencrypted, who can read it and for how long                                                 | `client-runtime/src/secretRequest.ts`, catalogs                                                                         |
| Less replay                 | Tool and agent text tells models to prefer the card, never repeat a secret and suggest rotating one that was pasted. A pasted `value` result carries that note                                 | `tools.ts`, `orchestrationInstructions.ts`                                                                              |

## Acceptance tests

| Check                                                                       | Test                                                                                                                             |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Pasted value absent from every SQLite table                                 | `EventSink.test.ts` "a pasted request_secret value and a registered secret never reach any SQLite table" (fails without the fix) |
| Direct, prefixed and `tool_call`-wrapped names                              | `secrets/withholdSecretToolInput.test.ts`                                                                                        |
| Registered secret redacted, encodings, bounds, false positives, performance | `secrets/secretLiterals.test.ts`, `secrets/withoutSecretValues.test.ts`                                                          |
| Run-scoped value deleted at run end, timed value kept                       | `SecretRequests.test.ts` "a run-scoped file is deleted..." and "a timed file survives its run ending..."                         |
| Thread deletion removes only that thread's values                           | `SecretRequests.test.ts` "deleting a thread removes its files and refs, not another thread's"                                    |
| Unreadable thread deletes nothing                                           | `SecretRequests.test.ts` "an unreadable thread keeps its files..."                                                               |
| Revoke removes value, file, ref and is idempotent                           | `SecretRequests.test.ts` "revoking a saved file request...", "revoking a saved ref..."                                           |
| Only a saved request can be revoked                                         | `SecretRequests.test.ts` "only a saved request can be revoked"                                                                   |
| Shorter and default expiry, legacy 24 hours                                 | `SecretRequests.test.ts` ttl tests                                                                                               |
| Revoked card record and compatibility                                       | `SecretRequestRecord.test.ts`, `contracts/src/secretRequestWire.test.ts`                                                         |
| Copy and display                                                            | `client-runtime/src/secretRequest.test.ts`                                                                                       |
| Pasted-value note and parameters                                            | `mcp/OrchestratorMcpService.activity.test.ts`                                                                                    |
| Existing behavior                                                           | The existing `SecretRequests`, MCP service, Orchestrator, adapter and scheduled-task suites                                      |

## Measured cost of redaction

With nothing registered, a 1 MB payload walk costs about 0.00014 ms. With the maximum 64 live values,
a clean 1 MB payload scans in about 7 ms and a 2 KB event string in about 4.5 microseconds.
Values shorter than 8 characters are not registered, to avoid redacting ordinary text.

## Limits we accept

- **Provider-owned stores are out of reach.** `~/.claude/projects`, `~/.codex/sessions` and the
  provider process keep their own copy of every tool call and result. A pasted `value`, and anything a
  command prints, is there regardless. Aether cannot redact or delete it.
- **The model has already seen** what the user pasted in chat and anything a command printed back.
  Redaction and revoke do not reverse exposure that already happened; rotate real credentials.
- **Files are plain files.** Any process of the same OS user can read a delivered file until it
  expires. Nothing here isolates one agent or project from another on the filesystem.
- **Literal matching only.** Split, re-encoded, encrypted or paraphrased copies are not caught.
- **Redaction follows the server run.** The registry is in memory, so after a restart a value that is
  still on disk is no longer redacted. Its expiry still applies.
- **A redacted event can differ from its in-memory copy.** If a registered secret appears inside a turn
  item that is later updated under a compare-and-set write, that single write can be skipped. This
  only happens when a secret was printed into that item, and it fails safe.
- **Cleanup is periodic.** Deleted threads and ended runs are noticed within about a minute, not instantly.
- **Older clients** show a revoked card as saved and the new card copy in English until translated.

## Deferred

Master-password vault, OS keyring, dedicated credential broker, protected browser injection, OS-level
isolation and the sandbox spike, session-only encryption, and model evals for the changed
agent-facing text (they call paid models; run `evals/mcp-tool-use` before release).
